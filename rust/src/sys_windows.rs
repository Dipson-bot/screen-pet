//! Windows' side: the see-through window, menus, words, the icon by the clock, files, start with Windows.
use crate::{data::Local, page, pet::{self, Ev, Rect}, testing};
use resvg::tiny_skia::{FilterQuality, Pixmap, PixmapPaint, Transform};
use std::{cell::{Cell, RefCell}, collections::HashMap, ffi::c_void, hash::{DefaultHasher, Hash, Hasher}, mem::{size_of, zeroed}, path::{Path, PathBuf}, ptr::{null, null_mut}, rc::Rc, sync::atomic::{AtomicIsize, Ordering}};
use windows_sys::Win32::{
    Foundation::*, Graphics::{Dwm::*, Gdi::*}, System::{DataExchange::*, LibraryLoader::GetModuleHandleW, Memory::*, Registry::*, Threading::CreateMutexW, Time::*},
    UI::{HiDpi::*, Input::KeyboardAndMouse::*, Shell::*, WindowsAndMessaging::*},
};
use super::{Item, Line, Screen, Text};

const WM_DO: u32 = WM_APP + 1;
const WM_TRAY: u32 = WM_APP + 2;
const WM_OPEN: u32 = WM_APP + 3;
/// tests: a line of the menu
const WM_PICK: u32 = WM_APP + 4;
/// tests: what js.txt says, for the Manage page
const WM_JS: u32 = WM_APP + 5;
pub const NO_VIEW: &str = "Screen-pet needs Microsoft Edge WebView2, which is part of Windows 11 and up-to-date Windows 10. It can be downloaded from Microsoft: search for \"WebView2 Runtime\".";

pub fn wide(s: &str) -> Vec<u16> { s.encode_utf16().chain([0]).collect() }
static PET: AtomicIsize = AtomicIsize::new(0);
fn hwnd() -> HWND { PET.load(Ordering::Relaxed) as HWND }
fn far() -> i32 { if testing() { -30000 } else { 0 } } // tests: off every screen

// ---------- the thread of the windows ----------
/// From any thread.
pub fn post(f: impl FnOnce() + Send + 'static) {
    let b: Box<Box<dyn FnOnce() + Send>> = Box::new(Box::new(f));
    unsafe { let p = Box::into_raw(b); if PostMessageW(hwnd(), WM_DO, 0, p as isize) == 0 { drop(Box::from_raw(p)); } }
}
pub fn run() { unsafe { let mut m: MSG = zeroed(); while GetMessageW(&mut m, null_mut(), 0, 0) > 0 { TranslateMessage(&m); DispatchMessageW(&m); } } }
/// At once, whatever is open: every change is already saved.
pub fn quit() { tray_icon(NIM_DELETE, None); std::process::exit(0) }
thread_local! {
    static TIMERS: RefCell<HashMap<usize, Rc<dyn Fn()>>> = RefCell::new(HashMap::new());
    static NEXT: Cell<usize> = const { Cell::new(1) };
}
/// Until it is dropped.
pub struct Timer(usize);
impl Timer {
    pub fn new(ms: u32, f: impl Fn() + 'static) -> Self {
        let id = NEXT.replace(NEXT.get() + 1);
        TIMERS.with_borrow_mut(|t| t.insert(id, Rc::new(f)));
        unsafe { SetTimer(hwnd(), id, ms, None); }
        Timer(id)
    }
}
impl Drop for Timer { fn drop(&mut self) { unsafe { KillTimer(hwnd(), self.0); } let _ = TIMERS.try_with(|t| t.borrow_mut().remove(&self.0)); } }

// ---------- one at a time ----------
fn class() -> Vec<u16> { let mut h = DefaultHasher::new(); crate::dir().to_string_lossy().to_lowercase().hash(&mut h); wide(&format!("ScreenPet{:x}", h.finish())) }
/// false = it runs already: that one opens its window.
pub fn alone() -> bool {
    unsafe {
        SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        CreateMutexW(null(), 0, class().as_ptr());
        if GetLastError() != ERROR_ALREADY_EXISTS { return true; }
        let w = FindWindowW(class().as_ptr(), null());
        if !w.is_null() { let mut id = 0; GetWindowThreadProcessId(w, &mut id); AllowSetForegroundWindow(id); PostMessageW(w, WM_OPEN, 0, 0); }
        false
    }
}

// ---------- the pet's window ----------
unsafe extern "system" fn on(h: HWND, msg: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    let at = || { let mut p = POINT { x: 0, y: 0 }; if testing() { p = POINT { x: (l & 0xffff) as i16 as i32, y: (l >> 16 & 0xffff) as i16 as i32 } } else { GetCursorPos(&mut p); } (p.x, p.y) };
    match msg {
        WM_TIMER => { let f = TIMERS.with_borrow(|t| t.get(&w).cloned()); if let Some(f) = f { f(); } }
        WM_DO => (*Box::from_raw(l as *mut Box<dyn FnOnce() + Send>))(),
        WM_LBUTTONDOWN => { SetCapture(h); let (x, y) = at(); pet::on(Ev::Down(x, y)); }
        WM_MOUSEMOVE => { let (x, y) = at(); pet::on(Ev::Move(x, y)); }
        WM_LBUTTONUP => { let (x, y) = at(); pet::on(Ev::Up(x, y)); ReleaseCapture(); }
        WM_CAPTURECHANGED => pet::on(Ev::Lost),
        WM_RBUTTONUP => pet::on(Ev::Menu),
        WM_DISPLAYCHANGE => post(|| pet::on(Ev::Changed)),
        WM_SETTINGCHANGE if w == 0 || w == SPI_SETWORKAREA as usize => post(|| pet::on(Ev::Changed)),
        WM_OPEN => pet::on(Ev::Open),
        WM_PICK if testing() => pet::picked(w),
        WM_JS if testing() => if let Some(d) = std::env::var_os("SCREEN_PET_SHOTS") { page::test(&std::fs::read_to_string(Path::new(&d).join("js.txt")).unwrap_or_default()); },
        WM_TRAY => match l as u32 { WM_LBUTTONUP => pet::on(Ev::Open), WM_RBUTTONUP => pet::on(Ev::Menu), _ => {} },
        WM_DESTROY => PostQuitMessage(0),
        m if m != 0 && m == TASKBAR.get() => tray_icon(NIM_ADD, None), // Explorer started again
        _ => return DefWindowProcW(h, msg, w, l),
    }
    0
}
thread_local! { static TASKBAR: Cell<u32> = const { Cell::new(0) }; }
pub struct Native(HWND);
impl Native {
    pub fn new() -> Self {
        unsafe {
            let (class, inst) = (class(), GetModuleHandleW(null()));
            RegisterClassW(&WNDCLASSW { lpfnWndProc: Some(on), hInstance: inst, lpszClassName: class.as_ptr(), hCursor: LoadCursorW(null_mut(), IDC_HAND), ..zeroed() });
            let h = CreateWindowExW(WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, class.as_ptr(), wide("Screen-pet").as_ptr(), WS_POPUP, 0, 0, 10, 10, null_mut(), null_mut(), inst, null());
            PET.store(h as isize, Ordering::Relaxed);
            TASKBAR.set(RegisterWindowMessageW(wide("TaskbarCreated").as_ptr()));
            Native(h)
        }
    }
    pub fn picture(&self, p: &Pixmap, x: i32, y: i32) {
        dib(p, |dc, _| unsafe {
            let (pos, size, zero) = (POINT { x: x + far(), y }, SIZE { cx: p.width() as i32, cy: p.height() as i32 }, POINT { x: 0, y: 0 });
            let blend = BLENDFUNCTION { BlendOp: AC_SRC_OVER as u8, BlendFlags: 0, SourceConstantAlpha: 255, AlphaFormat: AC_SRC_ALPHA as u8 };
            UpdateLayeredWindow(self.0, null_mut(), &pos, &size, dc, &zero, 0, &blend, ULW_ALPHA);
        });
    }
    pub fn place(&self, x: i32, y: i32) { unsafe { SetWindowPos(self.0, null_mut(), x + far(), y, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE); } }
    pub fn show(&self, on: bool) { unsafe { ShowWindow(self.0, if on { SW_SHOWNOACTIVATE } else { SW_HIDE }); } }
}
/// The picture as Windows draws with it.
fn dib(p: &Pixmap, f: impl FnOnce(HDC, &mut [u8])) {
    unsafe {
        let (w, h) = (p.width() as i32, p.height() as i32);
        let mut bi: BITMAPINFO = zeroed();
        bi.bmiHeader = BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: w, biHeight: -h, biPlanes: 1, biBitCount: 32, biCompression: BI_RGB, ..zeroed() };
        let mut bits = null_mut();
        let dc = CreateCompatibleDC(null_mut());
        let bmp = CreateDIBSection(dc, &bi, DIB_RGB_COLORS, &mut bits, null_mut(), 0);
        if !bmp.is_null() {
            let out = std::slice::from_raw_parts_mut(bits as *mut u8, (w * h * 4) as usize);
            for (o, i) in out.chunks_exact_mut(4).zip(p.data().chunks_exact(4)) { o.copy_from_slice(&[i[2], i[1], i[0], i[3]]); }
            let old = SelectObject(dc, bmp);
            f(dc, out);
            SelectObject(dc, old);
            DeleteObject(bmp);
        }
        DeleteDC(dc);
    }
}

// ---------- screens ----------
unsafe extern "system" fn each(m: HMONITOR, _: HDC, _: *mut RECT, l: LPARAM) -> i32 { (*(l as *mut Vec<Screen>)).push(screen(m)); 1 }
fn screen(m: HMONITOR) -> Screen {
    unsafe {
        let mut i = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..zeroed() };
        GetMonitorInfoW(m, &mut i);
        let r = i.rcWork;
        Screen { work: Rect { l: r.left, t: r.top, r: r.right, b: r.bottom }, main: i.dwFlags & MONITORINFOF_PRIMARY != 0 }
    }
}
pub fn screens() -> Vec<Screen> { let mut v: Vec<Screen> = Vec::new(); unsafe { EnumDisplayMonitors(null_mut(), null(), Some(each), &mut v as *mut _ as LPARAM); } v }
fn monitor(x: i32, y: i32) -> HMONITOR { unsafe { MonitorFromPoint(POINT { x, y }, MONITOR_DEFAULTTONEAREST) } }
pub fn work_at(x: i32, y: i32) -> Rect { screen(monitor(x, y)).work }
pub fn scale_at(x: i32, y: i32) -> f32 { let (mut a, mut b) = (96, 96); unsafe { GetDpiForMonitor(monitor(x, y), MDT_EFFECTIVE_DPI, &mut a, &mut b); } a as f32 / 96.0 }

// ---------- words ----------
fn font(px: f32, bold: bool) -> HFONT { unsafe { CreateFontW(-px.round() as i32, 0, 0, 0, if bold { 600 } else { 400 }, 0, 0, 0, DEFAULT_CHARSET as _, 0, 0, CLEARTYPE_QUALITY as _, 0, wide("Segoe UI").as_ptr()) } }
/// (width, height); `room` = before a new line starts.
pub fn measure(s: &str, px: f32, bold: bool, room: Option<f32>) -> (f32, f32) {
    unsafe {
        let dc = CreateCompatibleDC(null_mut());
        let f = font(px, bold);
        let old = SelectObject(dc, f);
        let mut r = RECT { left: 0, top: 0, right: room.unwrap_or(100_000.0) as i32, bottom: 0 };
        DrawTextW(dc, wide(s).as_ptr(), -1, &mut r, DT_CALCRECT | DT_NOPREFIX | if room.is_some() { DT_WORDBREAK | DT_EDITCONTROL } else { DT_SINGLELINE });
        SelectObject(dc, old); DeleteObject(f); DeleteDC(dc);
        (r.right as f32, r.bottom as f32)
    }
}
pub fn words(p: &mut Pixmap, all: &[Text]) {
    let mut done = Vec::new();
    dib(p, |dc, out| unsafe {
        SetBkMode(dc, TRANSPARENT as _);
        for t in all {
            let f = font(t.px, t.bold);
            let was = SelectObject(dc, f);
            SetTextColor(dc, (t.c >> 16 & 255) | (t.c & 0xff00) | (t.c & 255) << 16);
            let mut r = RECT { left: t.x.round() as i32, top: t.y.round() as i32, right: (t.x + t.w).ceil() as i32, bottom: (t.y + t.h).ceil() as i32 };
            DrawTextW(dc, wide(t.s).as_ptr(), -1, &mut r, DT_NOPREFIX | DT_END_ELLIPSIS | if t.wrap { DT_WORDBREAK | DT_EDITCONTROL } else { DT_SINGLELINE | DT_VCENTER } | match t.side { Line::Left => DT_LEFT, Line::Mid => DT_CENTER });
            SelectObject(dc, was);
            DeleteObject(f);
        }
        GdiFlush();
        done = out.to_vec();
    });
    // words are drawn on solid ground only: Windows' text drawing forgets how solid it was
    for (i, o) in p.data_mut().chunks_exact_mut(4).zip(done.chunks_exact(4)) { if i[3] == 255 { i[..3].copy_from_slice(&[o[2], o[1], o[0]]); } }
}

// ---------- menu and the icon by the clock ----------
unsafe fn menu(items: &[Item]) -> HMENU {
    let m = CreatePopupMenu();
    // one of several: a dot, else a tick
    for i in items {
        if i.line { AppendMenuW(m, MF_SEPARATOR, 0, null()); continue; }
        let how = MF_STRING | if i.on { MF_CHECKED } else { 0 } | if i.grey { MF_GRAYED } else { 0 };
        let name = wide(&i.name.replace('&', "&&"));
        match &i.sub { Some(s) => AppendMenuW(m, how | MF_POPUP, menu(s) as usize, name.as_ptr()), None => AppendMenuW(m, how, i.id, name.as_ptr()) };
    }
    m
}
/// The chosen line, 0 = none.
pub fn popup(items: &[Item]) -> usize {
    unsafe {
        let (m, mut at) = (menu(items), POINT { x: 0, y: 0 });
        GetCursorPos(&mut at);
        SetForegroundWindow(hwnd()); // else the menu stays open after a click elsewhere
        let r = TrackPopupMenu(m, TPM_RETURNCMD | TPM_RIGHTBUTTON, at.x, at.y, 0, hwnd(), null());
        PostMessageW(hwnd(), WM_NULL, 0, 0);
        DestroyMenu(m);
        r as usize
    }
}
fn tray_icon(what: NOTIFY_ICON_MESSAGE, say: Option<&str>) {
    if testing() { return; }
    unsafe {
        let mut d: NOTIFYICONDATAW = zeroed();
        (d.cbSize, d.hWnd, d.uID, d.uFlags, d.uCallbackMessage) = (size_of::<NOTIFYICONDATAW>() as u32, hwnd(), 1, NIF_MESSAGE | NIF_TIP, WM_TRAY);
        if what == NIM_ADD { d.uFlags |= NIF_ICON; d.hIcon = icon(GetSystemMetrics(SM_CXSMICON)); }
        let put = |to: &mut [u16], s: &str| { let n = to.len() - 1; for (o, c) in to.iter_mut().take(n).zip(s.encode_utf16()) { *o = c; } };
        put(&mut d.szTip, "Screen-pet");
        if let Some(s) = say { d.uFlags |= NIF_INFO; put(&mut d.szInfoTitle, "Screen-pet"); put(&mut d.szInfo, s); d.dwInfoFlags = NIIF_INFO; }
        Shell_NotifyIconW(what, &d);
        if !d.hIcon.is_null() { DestroyIcon(d.hIcon); }
    }
}
pub fn tray(_: fn(), _: fn() -> Vec<Item>, _: fn(usize)) { tray_icon(NIM_ADD, None); }
pub fn retray() {} // its menu is made when it is opened
pub fn notify(text: &str) { tray_icon(NIM_MODIFY, Some(text)); }
fn icon(n: i32) -> HICON {
    unsafe {
        let n = n.max(16);
        let ico = include_bytes!("../icons/icon.ico"); // one picture, a PNG after the 22-byte head
        let soft = PixmapPaint { quality: FilterQuality::Bilinear, ..Default::default() };
        let (Ok(mut big), Some(mut p)) = (Pixmap::decode_png(&ico[22..]), Pixmap::new(n as u32, n as u32)) else { return null_mut() };
        // smaller in halves, so thin lines stay
        while big.width() as i32 >= n * 2 { let Some(mut s) = Pixmap::new(big.width() / 2, big.height() / 2) else { break }; s.draw_pixmap(0, 0, big.as_ref(), &soft, Transform::from_scale(0.5, 0.5), None); big = s; }
        let k = n as f32 / big.width() as f32;
        p.draw_pixmap(0, 0, big.as_ref(), &soft, Transform::from_scale(k, k), None);
        let bgra: Vec<u8> = p.pixels().iter().flat_map(|c| { let c = c.demultiply(); [c.blue(), c.green(), c.red(), c.alpha()] }).collect();
        let color = CreateBitmap(n, n, 1, 32, bgra.as_ptr() as _);
        let mask = CreateBitmap(n, n, 1, 1, vec![0u8; ((n + 15) / 16 * 2 * n) as usize].as_ptr() as _);
        let i = CreateIconIndirect(&ICONINFO { fIcon: 1, xHotspot: 0, yHotspot: 0, hbmMask: mask, hbmColor: color });
        DeleteObject(color); DeleteObject(mask);
        i
    }
}

// ---------- the Manage window ----------
thread_local! { static CLOSED: Cell<Option<fn()>> = const { Cell::new(None) }; }
pub struct Frame(HWND);
unsafe extern "system" fn frame_on(h: HWND, msg: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    match msg {
        WM_CLOSE => { if let Some(f) = CLOSED.get() { f(); } 0 }
        WM_GETMINMAXINFO => { let k = GetDpiForWindow(h) as i32; (*(l as *mut MINMAXINFO)).ptMinTrackSize = POINT { x: 640 * k / 96, y: 480 * k / 96 }; 0 }
        WM_DPICHANGED => { let r = *(l as *const RECT); SetWindowPos(h, null_mut(), r.left, r.top, r.right - r.left, r.bottom - r.top, SWP_NOZORDER | SWP_NOACTIVATE); 0 }
        _ => DefWindowProcW(h, msg, w, l),
    }
}
impl Frame {
    pub fn new(title: &str, w: i32, h: i32, closed: fn()) -> Self {
        CLOSED.set(Some(closed));
        unsafe {
            let (class, inst) = (wide("ScreenPetLooks"), GetModuleHandleW(null()));
            static ONCE: std::sync::Once = std::sync::Once::new();
            ONCE.call_once(|| { RegisterClassW(&WNDCLASSW { lpfnWndProc: Some(frame_on), hInstance: inst, lpszClassName: class.as_ptr(), hCursor: LoadCursorW(null_mut(), IDC_ARROW), hIcon: icon(GetSystemMetrics(SM_CXICON)), hbrBackground: CreateSolidBrush(if dark() { 0x1c1817 } else { 0xf9f7f6 }), ..zeroed() }); });
            // in the middle of the screen the pointer is on
            let mut at = POINT { x: 0, y: 0 };
            GetCursorPos(&mut at);
            let (s, k) = (work_at(at.x, at.y), scale_at(at.x, at.y));
            let (w, h) = (((w as f32 * k) as i32).min(s.r - s.l), ((h as f32 * k) as i32).min(s.b - s.t));
            let f = CreateWindowExW(0, class.as_ptr(), wide(title).as_ptr(), WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN, (s.l + s.r - w) / 2 + far(), (s.t + s.b - h) / 2, w, h, null_mut(), null_mut(), inst, null());
            let on = dark() as i32;
            DwmSetWindowAttribute(f, DWMWA_USE_IMMERSIVE_DARK_MODE as _, &on as *const _ as _, 4);
            Frame(f)
        }
    }
    pub fn fill(&self, b: wry::WebViewBuilder) -> wry::Result<wry::WebView> { b.build(self) }
    pub fn front(&self) { unsafe { ShowWindow(self.0, if IsIconic(self.0) != 0 { SW_RESTORE } else { SW_SHOW }); SetForegroundWindow(self.0); } }
    pub fn raw(&self) -> *mut c_void { self.0 }
}
impl Drop for Frame { fn drop(&mut self) { unsafe { DestroyWindow(self.0); } } }
impl raw_window_handle::HasWindowHandle for Frame {
    fn window_handle(&self) -> Result<raw_window_handle::WindowHandle<'_>, raw_window_handle::HandleError> {
        let h = std::num::NonZeroIsize::new(self.0 as isize).ok_or(raw_window_handle::HandleError::Unavailable)?;
        Ok(unsafe { raw_window_handle::WindowHandle::borrow_raw(raw_window_handle::Win32WindowHandle::new(h).into()) })
    }
}

// ---------- asking, files, clipboard ----------
pub fn boxed(text: &str) { if testing() { eprintln!("{text}"); return; } unsafe { MessageBoxW(null_mut(), wide(text).as_ptr(), wide("Screen-pet").as_ptr(), MB_OK | MB_ICONINFORMATION | MB_TOPMOST | MB_SETFOREGROUND); } }
pub fn dark() -> bool {
    let (mut v, mut n) = (1u32, 4u32);
    unsafe { RegGetValueW(HKEY_CURRENT_USER, wide("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize").as_ptr(), wide("AppsUseLightTheme").as_ptr(), RRF_RT_REG_DWORD, null_mut(), &mut v as *mut u32 as _, &mut n); }
    v == 0
}
pub fn clip_text() -> String {
    const UNICODE: u32 = 13;
    unsafe {
        if OpenClipboard(hwnd()) == 0 { return String::new(); }
        let (h, mut s) = (GetClipboardData(UNICODE), String::new());
        if !h.is_null() {
            let p = GlobalLock(h) as *const u16;
            if !p.is_null() { let most = (GlobalSize(h) / 2).min(4000); let n = (0..most).find(|i| *p.add(*i) == 0).unwrap_or(most); s = String::from_utf16_lossy(std::slice::from_raw_parts(p, n)); GlobalUnlock(h); }
        }
        CloseClipboard();
        s
    }
}
pub fn pick_files(owner: *mut c_void, looks: bool) -> Vec<PathBuf> {
    use windows::{core::PCWSTR, Win32::{Foundation::HWND, System::Com::*, UI::Shell::{Common::COMDLG_FILTERSPEC, *}}};
    let pick = || unsafe {
        let d: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
        d.SetOptions(FOS_FORCEFILESYSTEM | FOS_FILEMUSTEXIST | FOS_NOCHANGEDIR | if looks { FILEOPENDIALOGOPTIONS(0) } else { FOS_ALLOWMULTISELECT })?;
        let (name, ext) = if looks { (wide("Looks file"), wide("*.json")) } else { (wide("Pictures"), wide("*.png;*.webp;*.gif;*.jpg;*.jpeg;*.svg")) };
        d.SetFileTypes(&[COMDLG_FILTERSPEC { pszName: PCWSTR(name.as_ptr()), pszSpec: PCWSTR(ext.as_ptr()) }])?;
        d.Show(Some(HWND(owner)))?;
        let all = d.GetResults()?;
        let mut out = Vec::new();
        for i in 0..all.GetCount()? { let p = all.GetItemAt(i)?.GetDisplayName(SIGDN_FILESYSPATH)?; out.push(PathBuf::from(p.to_string().unwrap_or_default())); CoTaskMemFree(Some(p.0 as _)); }
        windows::core::Result::Ok(out)
    };
    pick().unwrap_or_default() // cancelled
}

// ---------- start with Windows, local time ----------
const RUN: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";
pub fn at_login() -> bool { unsafe { RegGetValueW(HKEY_CURRENT_USER, wide(RUN).as_ptr(), wide("Screen-pet").as_ptr(), RRF_RT_REG_SZ, null_mut(), null_mut(), null_mut()) == 0 } }
pub fn set_at_login(on: bool) {
    if testing() { return; }
    unsafe {
        if !on { RegDeleteKeyValueW(HKEY_CURRENT_USER, wide(RUN).as_ptr(), wide("Screen-pet").as_ptr()); return; }
        let Ok(exe) = std::env::current_exe() else { return };
        let v = wide(&format!("\"{}\"", exe.display()));
        RegSetKeyValueW(HKEY_CURRENT_USER, wide(RUN).as_ptr(), wide("Screen-pet").as_ptr(), REG_SZ, v.as_ptr() as _, (v.len() * 2) as u32);
    }
}
pub fn local(ms: i64) -> Local {
    unsafe {
        let t = ((ms + 11_644_473_600_000) * 10_000) as u64;
        let f = FILETIME { dwLowDateTime: t as u32, dwHighDateTime: (t >> 32) as u32 };
        let (mut u, mut l): (SYSTEMTIME, SYSTEMTIME) = zeroed();
        FileTimeToSystemTime(&f, &mut u);
        SystemTimeToTzSpecificLocalTime(null(), &u, &mut l);
        pet::day(l.wYear as i32, l.wMonth, l.wDay, l.wHour, l.wMinute, l.wDayOfWeek)
    }
}
pub fn config() -> PathBuf { Path::new(&std::env::var("APPDATA").unwrap_or_default()).into() }
/// What the file window and the web view are made with.
pub fn ready() { unsafe { let _ = windows::Win32::System::Com::CoInitializeEx(None, windows::Win32::System::Com::COINIT_APARTMENTTHREADED); } }
