//! The Mac's side: a see-through panel that never takes the keyboard, menus, words, the icon in the menu bar.
use super::{Item, Line, Screen, Text};
use crate::pet::{self, Ev, Rect};
use block2::RcBlock;
use objc2::{define_class, msg_send, rc::Retained, runtime::AnyObject, sel, AnyThread, DefinedClass, MainThreadMarker, MainThreadOnly};
use objc2_app_kit::*;
use objc2_core_foundation::{kCFRunLoopCommonModes, CFRunLoop};
use objc2_foundation::*;
use resvg::tiny_skia::Pixmap;
use std::{cell::{Cell, OnceCell, RefCell}, ffi::c_void, path::PathBuf, ptr::{null_mut, NonNull}, sync::OnceLock};

pub const NO_VIEW: &str = "";

fn mtm() -> MainThreadMarker { MainThreadMarker::new().expect("windows live on the first thread") }

/// Pixels per point: the sharpest screen's. The system shrinks the pictures on the others.
fn scale() -> f32 {
    static S: OnceLock<f32> = OnceLock::new();
    *S.get_or_init(|| NSScreen::screens(mtm()).iter().map(|s| s.backingScaleFactor() as f32).fold(1.0, f32::max))
}
/// The Mac counts from the first screen's bottom left; the pet from its top left.
fn top() -> f64 { NSScreen::screens(mtm()).iter().next().map_or(0.0, |s| s.frame().size.height) }
fn px(v: f64) -> i32 { (v * scale() as f64).round() as i32 }
fn pt(v: i32) -> f64 { v as f64 / scale() as f64 }
fn pointer() -> (i32, i32) { let p = NSEvent::mouseLocation(); (px(p.x), px(top() - p.y)) }
pub fn screens() -> Vec<Screen> {
    let t = top();
    let rect = |r: NSRect| Rect { l: px(r.origin.x), t: px(t - r.origin.y - r.size.height), r: px(r.origin.x + r.size.width), b: px(t - r.origin.y) };
    NSScreen::screens(mtm()).iter().enumerate().map(|(i, s)| Screen { work: rect(s.visibleFrame()), main: i == 0 }).collect()
}

pub fn scale_at(_: i32, _: i32) -> f32 { scale() }

// ---------- the thread of the windows ----------
/// From any thread. Goes on while a menu or a question is open.
pub fn post(f: impl FnOnce() + Send + 'static) {
    let f = Cell::new(Some(f));
    let b = RcBlock::new(move || if let Some(f) = f.take() { f(); });
    let Some(main) = CFRunLoop::main() else { return };
    unsafe { main.perform_block(kCFRunLoopCommonModes.map(|m| m.as_ref()), Some(&b)); }
    main.wake_up();
}
pub fn run() {
    let app = NSApplication::sharedApplication(mtm());
    app.setActivationPolicy(NSApplicationActivationPolicy::Accessory); // no icon in the Dock
    edit_menu(&app);
    let b = RcBlock::new(|_: NonNull<NSNotification>| pet::on(Ev::Changed));
    let seen = unsafe { NSNotificationCenter::defaultCenter().addObserverForName_object_queue_usingBlock(Some(NSApplicationDidChangeScreenParametersNotification), None, None, &b) };
    app.run();
    drop(seen);
}
/// Never on the screen, but without it Cmd+V and the like do nothing in the Manage window.
fn edit_menu(app: &NSApplication) {
    let (bar, top, edit) = (NSMenu::new(mtm()), NSMenuItem::new(mtm()), NSMenu::new(mtm()));
    for (name, what, key) in [("Undo", sel!(undo:), "z"), ("Cut", sel!(cut:), "x"), ("Copy", sel!(copy:), "c"), ("Paste", sel!(paste:), "v"), ("Select All", sel!(selectAll:), "a"), ("Close", sel!(performClose:), "w")] {
        edit.addItem(&*unsafe { NSMenuItem::initWithTitle_action_keyEquivalent(NSMenuItem::alloc(mtm()), &NSString::from_str(name), Some(what), &NSString::from_str(key)) });
    }
    top.setSubmenu(Some(&edit));
    bar.addItem(&top);
    app.setMainMenu(Some(&bar));
}
pub struct Timer(Retained<NSTimer>);
impl Timer {
    pub fn new(ms: u32, f: impl Fn() + 'static) -> Self {
        let b = RcBlock::new(move |_: NonNull<NSTimer>| f());
        unsafe {
            let t = NSTimer::timerWithTimeInterval_repeats_block(ms as f64 / 1000.0, true, &b);
            NSRunLoop::currentRunLoop().addTimer_forMode(&t, NSRunLoopCommonModes);
            Timer(t)
        }
    }
}
impl Drop for Timer { fn drop(&mut self) { self.0.invalidate(); } }

// ---------- windows ----------
struct Ivars { image: RefCell<Option<Retained<NSImage>>> }
define_class!(
    #[unsafe(super(NSView))]
    #[thread_kind = MainThreadOnly]
    #[name = "ScreenPetView"]
    #[ivars = Ivars]
    struct View;
    impl View {
        #[unsafe(method(drawRect:))]
        fn draw(&self, _: NSRect) {
            let r = self.bounds();
            NSColor::clearColor().set();
            NSRectFill(r);
            if let Some(i) = &*self.ivars().image.borrow() { i.drawInRect(r); }
        }
        #[unsafe(method(acceptsFirstMouse:))]
        fn first(&self, _: Option<&NSEvent>) -> bool { true }
        #[unsafe(method(mouseDown:))]
        fn down(&self, _: &NSEvent) { let (x, y) = pointer(); pet::on(Ev::Down(x, y)); }
        #[unsafe(method(mouseUp:))]
        fn up(&self, _: &NSEvent) { let (x, y) = pointer(); pet::on(Ev::Up(x, y)); }
        #[unsafe(method(mouseDragged:))]
        fn dragged(&self, _: &NSEvent) { let (x, y) = pointer(); pet::on(Ev::Move(x, y)); }
        #[unsafe(method(mouseEntered:))]
        fn entered(&self, _: &NSEvent) { NSCursor::pointingHandCursor().set(); }
        #[unsafe(method(mouseExited:))]
        fn exited(&self, _: &NSEvent) { NSCursor::arrowCursor().set(); }
        #[unsafe(method(rightMouseUp:))]
        fn right_up(&self, _: &NSEvent) { pet::on(Ev::Menu); }
        #[unsafe(method(rightMouseDown:))]
        fn right_down(&self, _: &NSEvent) {}
        #[unsafe(method(viewDidChangeEffectiveAppearance))]
        fn look(&self) { post(|| pet::on(Ev::Changed)); }
    }
);

pub struct Native { win: Retained<NSPanel>, view: Retained<View> }
impl Native {
    pub fn new() -> Self {
        let m = mtm();
        let r = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(10.0, 10.0));
        let win = NSPanel::initWithContentRect_styleMask_backing_defer(NSPanel::alloc(m), r, NSWindowStyleMask::Borderless | NSWindowStyleMask::NonactivatingPanel, NSBackingStoreType::Buffered, false);
        let view = View::alloc(m).set_ivars(Ivars { image: RefCell::new(None) });
        let view: Retained<View> = unsafe { msg_send![super(view), initWithFrame: r] };
        unsafe {
            win.setReleasedWhenClosed(false);
            let area = NSTrackingArea::initWithRect_options_owner_userInfo(NSTrackingArea::alloc(), r, NSTrackingAreaOptions::MouseEnteredAndExited | NSTrackingAreaOptions::ActiveAlways | NSTrackingAreaOptions::InVisibleRect, Some(&view), None);
            view.addTrackingArea(&area);
        }
        win.setTitle(ns_string!("Screen-pet"));
        win.setOpaque(false);
        win.setBackgroundColor(Some(&NSColor::clearColor()));
        win.setHasShadow(false);
        win.setHidesOnDeactivate(false);
        win.setLevel(NSStatusWindowLevel);
        win.setCollectionBehavior(NSWindowCollectionBehavior::CanJoinAllSpaces | NSWindowCollectionBehavior::Stationary | NSWindowCollectionBehavior::FullScreenAuxiliary | NSWindowCollectionBehavior::IgnoresCycle);
        win.setContentView(Some(&view));
        Native { win, view }
    }
    fn frame(&self, x: i32, y: i32, size: NSSize) { self.win.setFrame_display(NSRect::new(NSPoint::new(pt(x), top() - pt(y) - size.height), size), false); }
    pub fn place(&self, x: i32, y: i32) { self.frame(x, y, self.win.frame().size); }
    pub fn picture(&self, p: &Pixmap, x: i32, y: i32) {
        let Some(rep) = bitmap(p) else { return };
        let size = NSSize::new(pt(p.width() as i32), pt(p.height() as i32));
        rep.setSize(size);
        let i = NSImage::initWithSize(NSImage::alloc(), size);
        i.addRepresentation(&rep);
        *self.view.ivars().image.borrow_mut() = Some(i);
        self.frame(x, y, size);
        self.view.setNeedsDisplay(true);
    }
    pub fn show(&self, on: bool) { if on { self.win.orderFrontRegardless(); } else { self.win.orderOut(None); } }
}
/// The same bytes as a picture of the Mac's (red, green, blue, then how solid; colours already times that).
fn bitmap(p: &Pixmap) -> Option<Retained<NSBitmapImageRep>> {
    let (w, h) = (p.width() as isize, p.height() as isize);
    unsafe {
        let r = NSBitmapImageRep::initWithBitmapDataPlanes_pixelsWide_pixelsHigh_bitsPerSample_samplesPerPixel_hasAlpha_isPlanar_colorSpaceName_bytesPerRow_bitsPerPixel(NSBitmapImageRep::alloc(), null_mut(), w, h, 8, 4, true, false, NSDeviceRGBColorSpace, w * 4, 32)?;
        std::ptr::copy_nonoverlapping(p.data().as_ptr(), r.bitmapData(), p.data().len());
        Some(r)
    }
}

// ---------- words ----------
fn styled(s: &str, size: f32, bold: bool, c: u32, side: Line, wrap: bool) -> Retained<NSAttributedString> {
    let font = NSFont::systemFontOfSize_weight(size as f64, unsafe { if bold { NSFontWeightSemibold } else { NSFontWeightRegular } });
    let part = |n: u32| (c >> n & 255) as f64 / 255.0;
    let color = NSColor::colorWithDeviceRed_green_blue_alpha(part(16), part(8), part(0), 1.0);
    let para = NSMutableParagraphStyle::new();
    para.setAlignment(match side { Line::Left => NSTextAlignment::Left, Line::Mid => NSTextAlignment::Center });
    para.setLineBreakMode(if wrap { NSLineBreakMode::ByWordWrapping } else { NSLineBreakMode::ByTruncatingTail });
    unsafe {
        let names: [&NSString; 3] = [NSFontAttributeName, NSForegroundColorAttributeName, NSParagraphStyleAttributeName];
        let values: [&AnyObject; 3] = [&font, &color, &para];
        NSAttributedString::initWithString_attributes(NSAttributedString::alloc(), &NSString::from_str(s), Some(&NSDictionary::from_slices(&names, &values)))
    }
}
const HOW: NSStringDrawingOptions = NSStringDrawingOptions(NSStringDrawingOptions::UsesLineFragmentOrigin.0 | NSStringDrawingOptions::TruncatesLastVisibleLine.0);
pub fn measure(s: &str, size: f32, bold: bool, wide: Option<f32>) -> (f32, f32) {
    let r = styled(s, size, bold, 0, Line::Left, wide.is_some()).boundingRectWithSize_options_context(NSSize::new(wide.unwrap_or(100_000.0) as f64, 100_000.0), NSStringDrawingOptions::UsesLineFragmentOrigin, None);
    (r.size.width as f32, r.size.height.ceil() as f32)
}
pub fn words(p: &mut Pixmap, all: &[Text]) {
    let Some(rep) = bitmap(p) else { return };
    let Some(ctx) = NSGraphicsContext::graphicsContextWithBitmapImageRep(&rep) else { return };
    NSGraphicsContext::saveGraphicsState_class();
    NSGraphicsContext::setCurrentContext(Some(&ctx));
    for t in all {
        let a = styled(t.s, t.px, t.bold, t.c, t.side, t.wrap);
        let high = if t.wrap { t.h as f64 } else { a.size().height };
        let above = t.y as f64 + if t.wrap { 0.0 } else { (t.h as f64 - high) / 2.0 };
        a.drawWithRect_options_context(NSRect::new(NSPoint::new(t.x as f64, p.height() as f64 - above - high), NSSize::new(t.w as f64, high)), HOW, None);
    }
    ctx.flushGraphics();
    NSGraphicsContext::restoreGraphicsState_class();
    unsafe { std::ptr::copy_nonoverlapping(rep.bitmapData() as *const u8, p.data_mut().as_mut_ptr(), p.data().len()); }
}

// ---------- menus and the icon in the menu bar ----------
thread_local! {
    static PICKED: Cell<usize> = const { Cell::new(0) };
    static HAND: OnceCell<Retained<Hand>> = const { OnceCell::new() };
    static ICON: OnceCell<Retained<NSStatusItem>> = const { OnceCell::new() };
}
define_class!(
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "ScreenPetHand"]
    struct Hand;
    unsafe impl NSObjectProtocol for Hand {}
    impl Hand {
        #[unsafe(method(pick:))]
        fn pick(&self, i: &NSMenuItem) { PICKED.set(i.tag() as usize); }
        #[unsafe(method(icon:))]
        fn icon(&self, _: Option<&AnyObject>) {
            pet::on(Ev::Menu);
        }
    }
);
fn hand() -> Retained<Hand> { HAND.with(|h| h.get_or_init(|| { let h = Hand::alloc(mtm()).set_ivars(()); unsafe { msg_send![super(h), init] } }).clone()) }
fn menu(items: &[Item]) -> Retained<NSMenu> {
    let m = NSMenu::new(mtm());
    m.setAutoenablesItems(false);
    for i in items {
        if i.line { m.addItem(&NSMenuItem::separatorItem(mtm())); continue; }
        let n = unsafe { NSMenuItem::initWithTitle_action_keyEquivalent(NSMenuItem::alloc(mtm()), &NSString::from_str(&i.name), i.sub.is_none().then_some(sel!(pick:)), ns_string!("")) };
        n.setTag(i.id as isize);
        n.setEnabled(!i.grey);
        if i.on { n.setState(NSControlStateValueOn); }
        match &i.sub { Some(s) => n.setSubmenu(Some(&menu(s))), None => unsafe { n.setTarget(Some(&hand())) } }
        m.addItem(&n);
    }
    m
}
/// The chosen line, 0 = none.
pub fn popup(items: &[Item]) -> usize {
    let (x, y) = pointer();
    PICKED.set(0);
    menu(items).popUpMenuPositioningItem_atLocation_inView(None, NSPoint::new(pt(x), top() - pt(y)), None);
    PICKED.replace(0)
}
pub fn retray() {} // its menu is made when it is opened
pub fn tray(_: fn(), _: fn() -> Vec<Item>, _: fn(usize)) {
    ICON.with(|i| { i.get_or_init(|| {
        let i = NSStatusBar::systemStatusBar().statusItemWithLength(NSVariableStatusItemLength);
        if let Some(b) = i.button(mtm()) {
            let ico = include_bytes!("../icons/icon.ico"); // one picture, a PNG after the 22-byte head
            if let Some(p) = NSImage::initWithData(NSImage::alloc(), &NSData::with_bytes(&ico[22..])) { p.setSize(NSSize::new(18.0, 18.0)); b.setImage(Some(&p)); }
            b.setToolTip(Some(ns_string!("Screen-pet")));
            unsafe { b.setTarget(Some(&hand())); b.setAction(Some(sel!(icon:))); }
            b.sendActionOn(NSEventMask::LeftMouseUp | NSEventMask::RightMouseUp);
        }
        i
    }); });
}

// ---------- the Manage window ----------
#[allow(deprecated)] // the newer way is only there from macOS 14
fn come_forward() { NSApplication::sharedApplication(mtm()).activateIgnoringOtherApps(true); }
pub struct Frame { win: Retained<NSWindow>, seen: Retained<objc2::runtime::ProtocolObject<dyn NSObjectProtocol>> }
impl Frame {
    pub fn new(title: &str, w: i32, h: i32, closed: fn()) -> Self {
        let r = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(w as f64, h as f64));
        let win = unsafe { NSWindow::initWithContentRect_styleMask_backing_defer(NSWindow::alloc(mtm()), r, NSWindowStyleMask::Titled | NSWindowStyleMask::Closable | NSWindowStyleMask::Miniaturizable | NSWindowStyleMask::Resizable, NSBackingStoreType::Buffered, false) };
        unsafe { win.setReleasedWhenClosed(false); }
        win.setTitle(&NSString::from_str(title));
        win.setContentMinSize(NSSize::new(640.0, 480.0));
        win.center();
        let b = RcBlock::new(move |_: NonNull<NSNotification>| closed());
        let seen = unsafe { NSNotificationCenter::defaultCenter().addObserverForName_object_queue_usingBlock(Some(NSWindowWillCloseNotification), Some(&win), None, &b) };
        Frame { win, seen }
    }
    pub fn fill(&self, b: wry::WebViewBuilder) -> wry::Result<wry::WebView> { b.build(self) }
    pub fn front(&self) { come_forward(); self.win.deminiaturize(None); self.win.makeKeyAndOrderFront(None); self.win.orderFrontRegardless(); }
    pub fn raw(&self) -> *mut c_void { null_mut() }
}
impl Drop for Frame { fn drop(&mut self) { unsafe { NSNotificationCenter::defaultCenter().removeObserver((*self.seen).as_ref()); } self.win.close(); } }
impl raw_window_handle::HasWindowHandle for Frame {
    fn window_handle(&self) -> Result<raw_window_handle::WindowHandle<'_>, raw_window_handle::HandleError> {
        let v = self.win.contentView().ok_or(raw_window_handle::HandleError::Unavailable)?;
        let h = raw_window_handle::AppKitWindowHandle::new(NonNull::from(&*v).cast());
        Ok(unsafe { raw_window_handle::WindowHandle::borrow_raw(h.into()) })
    }
}

// ---------- asking, files, clipboard ----------
pub fn boxed(text: &str) {
    if crate::testing() { eprintln!("{text}"); return; }
    come_forward();
    let a = NSAlert::new(mtm());
    a.setMessageText(ns_string!("Screen-pet"));
    a.setInformativeText(&NSString::from_str(text));
    a.runModal();
}
#[allow(deprecated)] // the newer way needs one more library
pub fn pick_files(_: *mut c_void, looks: bool) -> Vec<PathBuf> {
    let p = NSOpenPanel::openPanel(mtm());
    p.setCanChooseFiles(true);
    p.setAllowsMultipleSelection(!looks);
    let kinds: Vec<_> = if looks { &["json"][..] } else { &["png", "webp", "gif", "jpg", "jpeg", "svg"] }.iter().map(|s| NSString::from_str(s)).collect();
    p.setAllowedFileTypes(Some(&NSArray::from_retained_slice(&kinds)));
    if p.runModal() != NSModalResponseOK { return Vec::new(); }
    p.URLs().iter().filter_map(|u| u.path()).map(|p| p.to_string().into()).collect()
}
pub fn clip_text() -> String { NSPasteboard::generalPasteboard().stringForType(unsafe { NSPasteboardTypeString }).map(|s| s.to_string().chars().take(4000).collect()).unwrap_or_default() }
pub fn dark() -> bool { NSUserDefaults::standardUserDefaults().stringForKey(ns_string!("AppleInterfaceStyle")).is_some_and(|s| s.to_string() == "Dark") }
