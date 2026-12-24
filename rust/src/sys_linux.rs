//! Linux's side, with GTK: a see-through window the desktop leaves alone, menus, words, the icon by the clock.
use super::{Item, Line, Screen, Text};
use crate::pet::{self, Ev, Rect};
use gtk::{cairo, gdk, gio, glib, pango, prelude::*};
use resvg::tiny_skia::Pixmap;
use std::{cell::{Cell, RefCell}, ffi::{c_char, c_int, c_void, CString}, path::PathBuf, ptr::null_mut, rc::Rc, time::Duration};

pub const NO_VIEW: &str = "Screen-pet needs WebKitGTK 4.1 (libwebkit2gtk-4.1) from your system's packages.";

/// Before anything else here. A Wayland window can't choose its place or stay in front: X11's can, also inside Wayland.
fn init() {
    thread_local! { static DONE: Cell<bool> = const { Cell::new(false) }; }
    if DONE.replace(true) { return; }
    gdk::set_allowed_backends("x11");
    if gtk::init().is_err() { eprintln!("Screen-pet needs a desktop (X11 or XWayland)."); std::process::exit(1); }
    if let Some(s) = gdk::Screen::default() { s.connect_monitors_changed(|_| pet::on(Ev::Changed)); s.connect_size_changed(|_| pet::on(Ev::Changed)); }
}
fn display() -> gdk::Display { init(); gdk::Display::default().expect("a display") }

/// Pixels per point: the sharpest screen's.
fn scale() -> f32 { let d = display(); (0..d.n_monitors()).filter_map(|i| d.monitor(i)).map(|m| m.scale_factor()).max().unwrap_or(1).max(1) as f32 }
fn px(v: i32) -> i32 { v * scale() as i32 }
fn pt(v: i32) -> i32 { v.div_euclid(scale() as i32) }
pub fn screens() -> Vec<Screen> {
    let d = display();
    let first = d.primary_monitor();
    let rect = |r: gdk::Rectangle| Rect { l: px(r.x()), t: px(r.y()), r: px(r.x() + r.width()), b: px(r.y() + r.height()) };
    (0..d.n_monitors()).filter_map(|i| Some((i, d.monitor(i)?))).map(|(i, m)| Screen { work: rect(m.workarea()), main: first.as_ref().map_or(i == 0, |f| *f == m) }).collect()
}

pub fn scale_at(_: i32, _: i32) -> f32 { scale() }

// ---------- the thread of the windows ----------
/// From any thread. Goes on while a menu or a question is open.
pub fn post(f: impl FnOnce() + Send + 'static) { glib::idle_add_once(f); }
pub fn run() { init(); gtk::main(); }
pub struct Timer(Cell<Option<glib::SourceId>>);
impl Timer {
    pub fn new(ms: u32, f: impl Fn() + 'static) -> Self { Timer(Cell::new(Some(glib::timeout_add_local(Duration::from_millis(ms as u64), move || { f(); glib::ControlFlow::Continue })))) }
}
impl Drop for Timer { fn drop(&mut self) { if let Some(t) = self.0.take() { t.remove(); } } }

// ---------- windows ----------
pub struct Native { win: gtk::Window, image: Rc<RefCell<Option<cairo::ImageSurface>>>, at: Cell<(i32, i32)> }
impl Native {
    pub fn new() -> Self {
        init();
        let win = gtk::Window::new(gtk::WindowType::Popup);
        win.set_title("Screen-pet");
        win.set_app_paintable(true);
        if let Some(v) = gdk::Screen::default().and_then(|s| s.rgba_visual()) { win.set_visual(Some(&v)); }
        win.add_events(gdk::EventMask::BUTTON_PRESS_MASK | gdk::EventMask::BUTTON_RELEASE_MASK | gdk::EventMask::POINTER_MOTION_MASK);
        let image: Rc<RefCell<Option<cairo::ImageSurface>>> = Rc::default();
        let i = image.clone();
        win.connect_draw(move |_, c| {
            c.set_operator(cairo::Operator::Source);
            match &*i.borrow() { Some(s) => { let _ = c.set_source_surface(s, 0.0, 0.0); } None => c.set_source_rgba(0.0, 0.0, 0.0, 0.0) }
            let _ = c.paint();
            glib::Propagation::Stop
        });
        let at = |e: (f64, f64)| { let s = scale() as f64; ((e.0 * s) as i32, (e.1 * s) as i32) };
        win.connect_button_press_event(move |_, e| { if e.button() == 1 && e.event_type() == gdk::EventType::ButtonPress { let (x, y) = at(e.root()); pet::on(Ev::Down(x, y)); } glib::Propagation::Stop });
        win.connect_button_release_event(move |_, e| { match e.button() { 1 => { let (x, y) = at(e.root()); pet::on(Ev::Up(x, y)); } 3 => pet::on(Ev::Menu), _ => {} } glib::Propagation::Stop });
        win.connect_motion_notify_event(move |_, e| { let (x, y) = at(e.root()); pet::on(Ev::Move(x, y)); glib::Propagation::Stop });
        win.connect_realize(|w| if let Some(g) = w.window() { g.set_cursor(gdk::Cursor::from_name(&g.display(), "pointer").as_ref()); });
        win.realize();
        Native { win, image, at: Cell::new((0, 0)) }
    }
    pub fn place(&self, x: i32, y: i32) { let to = (pt(x), pt(y)); if self.at.replace(to) != to { self.win.move_(to.0, to.1); } }
    pub fn picture(&self, p: &Pixmap, x: i32, y: i32) {
        let Some(s) = surface(p) else { return };
        let k = scale();
        s.set_device_scale(k as f64, k as f64);
        let (w, h) = ((p.width() as f32 / k).ceil() as i32, (p.height() as f32 / k).ceil() as i32);
        self.win.resize(w.max(1), h.max(1));
        // clicks go through wherever it is empty
        self.win.input_shape_combine_region(gdk::prelude::GdkSurfaceExt::create_region(&*s).as_ref());
        *self.image.borrow_mut() = Some(s);
        self.place(x, y);
        self.win.queue_draw();
    }
    pub fn show(&self, on: bool) { if on { self.win.show(); let (x, y) = self.at.get(); self.win.move_(x, y); } else { self.win.hide(); } }
}
/// Red, green, blue and how solid -> cairo's order.
fn surface(p: &Pixmap) -> Option<cairo::ImageSurface> {
    let (w, h) = (p.width() as i32, p.height() as i32);
    let mut s = cairo::ImageSurface::create(cairo::Format::ARgb32, w, h).ok()?;
    let row = s.stride() as usize;
    {
        let mut d = s.data().ok()?;
        for (o, i) in d.chunks_exact_mut(row).zip(p.data().chunks_exact(w as usize * 4)) {
            for (o, i) in o.chunks_exact_mut(4).zip(i.chunks_exact(4)) { o.copy_from_slice(&u32::from_be_bytes([i[3], i[0], i[1], i[2]]).to_ne_bytes()); }
        }
    }
    Some(s)
}

// ---------- words ----------
fn layout(c: &cairo::Context, s: &str, size: f32, bold: bool, wide: Option<f32>) -> pango::Layout {
    let l = pangocairo::functions::create_layout(c);
    let mut f = pango::FontDescription::new();
    f.set_family("Inter, Ubuntu, Cantarell, Noto Sans, DejaVu Sans, sans-serif");
    f.set_weight(if bold { pango::Weight::Semibold } else { pango::Weight::Normal });
    f.set_absolute_size(size as f64 * pango::SCALE as f64);
    l.set_font_description(Some(&f));
    l.set_text(s);
    if let Some(w) = wide { l.set_width((w * pango::SCALE as f32) as i32); l.set_wrap(pango::WrapMode::WordChar); }
    l
}
pub fn measure(s: &str, size: f32, bold: bool, wide: Option<f32>) -> (f32, f32) {
    let Ok(c) = cairo::ImageSurface::create(cairo::Format::ARgb32, 1, 1).and_then(|i| cairo::Context::new(&i)) else { return (0.0, 0.0) };
    let (w, h) = layout(&c, s, size, bold, wide).size();
    (w as f32 / pango::SCALE as f32, (h as f32 / pango::SCALE as f32).ceil())
}
pub fn words(p: &mut Pixmap, all: &[Text]) {
    let Some(mut s) = surface(p) else { return };
    {
        let Ok(c) = cairo::Context::new(&s) else { return };
        for t in all {
            let l = layout(&c, t.s, t.px, t.bold, Some(t.w));
            l.set_alignment(match t.side { Line::Left => pango::Alignment::Left, Line::Mid => pango::Alignment::Center });
            l.set_ellipsize(pango::EllipsizeMode::End);
            l.set_height(if t.wrap { (t.h * pango::SCALE as f32) as i32 } else { -1 });
            let part = |n: u32| (t.c >> n & 255) as f64 / 255.0;
            c.set_source_rgb(part(16), part(8), part(0));
            let high = l.size().1 as f32 / pango::SCALE as f32;
            c.move_to(t.x as f64, (t.y + if t.wrap { 0.0 } else { (t.h - high) / 2.0 }) as f64);
            pangocairo::functions::show_layout(&c, &l);
        }
    }
    s.flush();
    let (w, row) = (p.width() as usize * 4, s.stride() as usize);
    let Ok(d) = s.data() else { return };
    for (o, i) in p.data_mut().chunks_exact_mut(w).zip(d.chunks_exact(row)) {
        for (o, i) in o.chunks_exact_mut(4).zip(i.chunks_exact(4)) { let [a, r, g, b] = u32::from_ne_bytes([i[0], i[1], i[2], i[3]]).to_be_bytes(); o.copy_from_slice(&[r, g, b, a]); }
    }
}

// ---------- menus ----------
fn menu(items: &[Item], picked: Rc<dyn Fn(usize)>) -> gtk::Menu {
    let m = gtk::Menu::new();
    for i in items {
        let row: gtk::MenuItem = if i.line { gtk::SeparatorMenuItem::new().upcast() } else if i.on { let c = gtk::CheckMenuItem::with_label(&i.name); c.set_active(true); c.upcast() } else { gtk::MenuItem::with_label(&i.name) };
        row.set_sensitive(!i.grey);
        if let Some(s) = &i.sub { row.set_submenu(Some(&menu(s, picked.clone()))); } else if !i.line { let (id, f) = (i.id, picked.clone()); row.connect_activate(move |_| f(id)); }
        m.append(&row);
    }
    m.show_all();
    m
}
/// The chosen line, 0 = none.
pub fn popup(items: &[Item]) -> usize {
    let got = Rc::new(Cell::new(0));
    let g = got.clone();
    let m = menu(items, Rc::new(move |id| g.set(id)));
    let open = Rc::new(Cell::new(true));
    let o = open.clone();
    // the line is told after the menu closed: leave a moment later
    m.connect_deactivate(move |_| { let o = o.clone(); glib::idle_add_local_once(move || if o.replace(false) { gtk::main_quit(); }); });
    m.popup_easy(0, gtk::current_event_time());
    if !m.is_visible() { return 0; } // something else holds the pointer
    gtk::main();
    got.get()
}

// ---------- the icon by the clock ----------
/// The desktops' shared "app indicator" library, if this computer has it. Without it there is no icon: the pet's
/// own menu does the same.
struct Bar { it: *mut c_void, set_menu: unsafe extern "C" fn(*mut c_void, *mut gtk::ffi::GtkMenu), title: unsafe extern "C" fn(*mut c_void, *const c_char), names: Vec<String>, _menu: gtk::Menu }
thread_local! { static BAR: RefCell<Option<Bar>> = const { RefCell::new(None) }; static LINES: Cell<Option<(fn() -> Vec<Item>, fn(usize))>> = const { Cell::new(None) }; }
fn bar() -> Option<Bar> {
    let f = crate::dir().join("tray.png");
    let ico = include_bytes!("../icons/icon.ico"); // one picture, a PNG after the 22-byte head
    let _ = std::fs::create_dir_all(crate::dir());
    std::fs::write(&f, &ico[22..]).ok()?;
    unsafe {
        let lib = ["libayatana-appindicator3.so.1", "libappindicator3.so.1"].iter().find_map(|n| libloading::Library::new(*n).ok())?;
        let lib: &'static libloading::Library = Box::leak(Box::new(lib)); // in use until the end
        let new: libloading::Symbol<unsafe extern "C" fn(*const c_char, *const c_char, c_int) -> *mut c_void> = lib.get(b"app_indicator_new\0").ok()?;
        let status: libloading::Symbol<unsafe extern "C" fn(*mut c_void, c_int)> = lib.get(b"app_indicator_set_status\0").ok()?;
        let set_menu = *lib.get(b"app_indicator_set_menu\0").ok()?;
        let title = *lib.get(b"app_indicator_set_title\0").ok()?;
        let (id, icon) = (CString::new("screen-pet").ok()?, CString::new(f.to_str()?).ok()?);
        let it = new(id.as_ptr(), icon.as_ptr(), 0);
        if it.is_null() { return None; }
        status(it, 1); // shown
        Some(Bar { it, set_menu, title, names: Vec::new(), _menu: gtk::Menu::new() })
    }
}
fn names(l: &[Item], to: &mut Vec<String>) { for i in l { to.push(format!("{}{}{}", i.on, i.grey, i.name)); if let Some(s) = &i.sub { names(s, to); } } }
pub fn tray(_: fn(), lines: fn() -> Vec<Item>, picked: fn(usize)) { LINES.set(Some((lines, picked))); BAR.set(bar()); retray(); }
/// The desktop keeps this menu itself: a new one when a line of it changed.
pub fn retray() {
    let Some((lines, picked)) = LINES.get() else { return };
    let l = lines();
    BAR.with_borrow_mut(|b| {
        let Some(b) = b else { return };
        let mut n = Vec::new();
        names(&l, &mut n);
        if n == b.names { return; }
        let m = menu(&l, Rc::new(move |id| post(move || picked(id))));
        unsafe { (b.set_menu)(b.it, m.as_ptr()); (b.title)(b.it, c"Screen-pet".as_ptr()); }
        (b.names, b._menu) = (n, m);
    });
}

// ---------- the Manage window ----------
pub struct Frame { win: gtk::Window, room: gtk::Box }
impl Frame {
    pub fn new(title: &str, w: i32, h: i32, closed: fn()) -> Self {
        init();
        let (win, room) = (gtk::Window::new(gtk::WindowType::Toplevel), gtk::Box::new(gtk::Orientation::Vertical, 0));
        win.set_title(title);
        win.set_default_size(w, h);
        room.set_size_request(640, 480);
        win.set_position(gtk::WindowPosition::Center);
        win.set_icon(gdk::gdk_pixbuf::Pixbuf::from_read(&include_bytes!("../../src/icon.png")[..]).ok().as_ref());
        win.add(&room);
        win.connect_delete_event(move |_, _| { closed(); glib::Propagation::Stop });
        Frame { win, room }
    }
    pub fn fill(&self, b: wry::WebViewBuilder) -> wry::Result<wry::WebView> { use wry::WebViewBuilderExtUnix; b.build_gtk(&self.room) }
    pub fn front(&self) { self.win.show_all(); self.win.present(); }
    pub fn raw(&self) -> *mut c_void { null_mut() }
}
impl Drop for Frame { fn drop(&mut self) { unsafe { self.win.destroy(); } } }

// ---------- asking, files, clipboard ----------
pub fn boxed(text: &str) {
    if crate::testing() { eprintln!("{text}"); return; }
    init();
    let d = gtk::MessageDialog::new(None::<&gtk::Window>, gtk::DialogFlags::empty(), gtk::MessageType::Info, gtk::ButtonsType::Ok, text);
    d.set_title("Screen-pet");
    d.set_keep_above(true);
    d.set_position(gtk::WindowPosition::Center);
    d.run();
    unsafe { d.destroy(); }
}
pub fn pick_files(_: *mut c_void, looks: bool) -> Vec<PathBuf> {
    let d = gtk::FileChooserNative::new(Some(if looks { "Import a looks file" } else { "Add pictures" }), None::<&gtk::Window>, gtk::FileChooserAction::Open, None, None);
    d.set_select_multiple(!looks);
    let f = gtk::FileFilter::new();
    for e in if looks { &["json"][..] } else { &["png", "webp", "gif", "jpg", "jpeg", "svg"] } { f.add_pattern(&format!("*.{e}")); f.add_pattern(&format!("*.{}", e.to_uppercase())); }
    d.add_filter(&f);
    if d.run() == gtk::ResponseType::Accept { d.filenames() } else { Vec::new() }
}
pub fn clip_text() -> String { gtk::Clipboard::get(&gdk::SELECTION_CLIPBOARD).wait_for_text().map(|s| s.chars().take(4000).collect()).unwrap_or_default() }
/// The desktop's light / dark choice; else the theme's own.
pub fn dark() -> bool {
    const G: &str = "org.gnome.desktop.interface";
    let known = gio::SettingsSchemaSource::default().and_then(|s| s.lookup(G, true)).is_some_and(|s| s.has_key("color-scheme"));
    if known { match gio::Settings::new(G).string("color-scheme").as_str() { "prefer-dark" => return true, "prefer-light" => return false, _ => {} } }
    gtk::Settings::default().is_some_and(|s| s.is_gtk_application_prefer_dark_theme() || s.gtk_theme_name().is_some_and(|n| n.to_lowercase().contains("dark")))
}
