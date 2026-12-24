//! The pet: one see-through window with the look it wears, its speech bubble and its timer. Nothing runs while it stands
//! still: the next thing that happens (a switch, a Move, a second of the timer) has its own single alarm.
use crate::{art::{keys, svg, Art, Tf, ROOM}, data::{Data, Local}, page, sys::{self, Item, Line, Native, Text, Timer}};
use resvg::tiny_skia::{Pixmap, PixmapPaint, Transform};
use serde_json::{json, Value};
use std::{cell::RefCell, fmt::Write, time::{Duration, Instant, SystemTime, UNIX_EPOCH}};

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Rect { pub l: i32, pub t: i32, pub r: i32, pub b: i32 }
impl Rect {
    pub fn has(&self, x: i32, y: i32) -> bool { x >= self.l && x < self.r && y >= self.t && y < self.b }
    fn at(x: i32, y: i32, w: i32, h: i32) -> Rect { Rect { l: x, t: y, r: x + w, b: y + h } }
    fn with(self, o: Rect) -> Rect { Rect { l: self.l.min(o.l), t: self.t.min(o.t), r: self.r.max(o.r), b: self.b.max(o.b) } }
}
/// What the system tells: the pointer (in pixels of the whole screen), other screens or colours, another start of the app.
#[derive(Clone, Copy, PartialEq, Debug)]
#[cfg_attr(not(windows), allow(dead_code))]
pub enum Ev { Down(i32, i32), Move(i32, i32), Up(i32, i32), Lost, Menu, Changed, Open }
#[derive(Clone, Copy, PartialEq)]
enum Spot { Bubble, Stop, Card }
struct Drag { from: (i32, i32), foot: (i32, i32), moved: bool }

struct Pet {
    d: Data,
    win: Native,
    art: Option<Art>,
    /// the look that is worn and how it was drawn
    worn: Option<(u64, bool, u32)>,
    dpi: f32,
    /// the middle under its feet, on the screen
    foot: (i32, i32),
    up: bool,
    mv: Option<Instant>,
    again: bool,
    land: Option<Instant>,
    drag: Option<Drag>,
    clicked: Option<(Instant, i32, i32)>,
    say: Option<String>,
    spots: Vec<(Rect, Spot)>,
    slot: Option<u64>,
    switched: Instant,
    since: Instant,
    tick: Option<(u32, Timer)>,
    wake: Option<Timer>,
    second: Option<Timer>,
    quiet: Option<Timer>,
}
thread_local! { static P: RefCell<Option<Pet>> = const { RefCell::new(None) }; }
/// None before the start, and for something the system tells in the middle of a change.
fn with<T>(f: impl FnOnce(&mut Pet) -> T) -> Option<T> { P.with(|p| p.try_borrow_mut().ok()?.as_mut().map(f)) }
pub fn now() -> i64 { SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64) }
fn dots(ms: u64) -> u32 { ms.min(3_600_000) as u32 + 15 }

impl Pet {
    fn px(&self) -> f32 { self.d.px() * self.dpi }
    fn q(&self, v: f32) -> i32 { (v * self.dpi).round() as i32 }
    fn room(&self) -> Rect {
        let s = self.px() / 100.0;
        Rect::at(self.foot.0 - ((50.0 - ROOM.0) * s).round() as i32, self.foot.1 - ((100.0 - ROOM.1) * s).round() as i32, (ROOM.2 * s).round() as i32, (ROOM.3 * s).round() as i32)
    }
    /// Its saved place, or the bottom right corner when that isn't on a screen (any more).
    fn stand(&mut self) {
        if let (Some(x), Some(y)) = (self.d.get("pos")["x"].as_f64(), self.d.get("pos")["y"].as_f64()) { // from the version before: the corner of its window, in points
            let (k, px) = (sys::screens().iter().find(|s| s.main).map_or(1.0, |s| sys::scale_at(s.work.l, s.work.t)), self.d.px());
            let at = |v: f64, more: f32| ((v as f32 + more) * k) as i32;
            self.d.put("foot", json!([at(x, (px + 60.0).max(210.0) / 2.0), at(y, px + 90.0)]));
            self.d.put("pos", Value::Null);
        }
        let f = self.d.get("foot");
        let saved = f[0].as_i64().zip(f[1].as_i64()).map(|(x, y)| (x as i32, y as i32));
        self.foot = match saved {
            Some((x, y)) => { // most of it always stays where it can be seen and reached
                let w = sys::work_at(x, y - 1);
                self.dpi = sys::scale_at(x.clamp(w.l, w.r - 1), y.clamp(w.t, w.b - 1));
                let part = |k: f32| (self.px() * k) as i32;
                (x.clamp(w.l - part(0.25), w.r + part(0.25)), y.clamp(w.t + part(0.3), w.b + part(0.6)))
            }
            None => {
                let all = sys::screens();
                let Some(s) = all.iter().find(|s| s.main).or(all.first()) else { return };
                self.dpi = sys::scale_at((s.work.l + s.work.r) / 2, (s.work.t + s.work.b) / 2);
                (s.work.r - self.q(24.0 + (self.d.px() + 60.0).max(210.0) / 2.0), s.work.b - self.q(38.0))
            }
        };
    }
    /// Wears the look of now. true = it is another one.
    fn wear(&mut self) -> bool {
        let (i, _) = self.d.current(now());
        let still = self.d.is("still");
        let want = i.map(|i| (self.d.looks[i].key, still, self.px().round() as u32));
        if want == self.worn { return false; }
        let other = want.map(|w| w.0) != self.worn.map(|w| w.0);
        self.worn = want;
        self.art = None; // the old pictures go before the new ones come
        self.art = i.and_then(|i| self.d.look(i)).and_then(|l| Art::new(&l, still, self.px(), self.dpi));
        self.mv = None;
        self.since = Instant::now();
        other
    }
    fn play(&mut self) { if !self.d.is("still") && self.art.is_some() { self.mv = Some(Instant::now()); self.go(); } }

    /// The picture and how it is bent right now, and how long until that changes (ms, 0 = it doesn't).
    fn frame(&mut self) -> (usize, Tf, u32) {
        let plain = Tf::default();
        if self.drag.as_ref().is_some_and(|d| d.moved) { return (0, Tf { sx: 1.06, sy: 0.95, ..plain }, 0); }
        let Some(a) = &self.art else { return (0, plain, 0) };
        // a GIF goes on whatever it does
        let (mut n, mut next) = (0, 0);
        if !a.gif.is_empty() {
            let mut t = (self.since.elapsed().as_millis() % a.gif.iter().map(|m| *m as u128).sum::<u128>().max(1)) as u32;
            for (i, m) in a.gif.iter().enumerate() { if t < *m { (n, next) = (i, (m - t).max(10)); break; } t -= m; }
        }
        if let Some(l) = self.land {
            let k = l.elapsed().as_secs_f32() / 0.5;
            if k < 1.0 { let v = keys(k, &[(0.0, [0.0, 1.18, 0.78]), (0.55, [0.0, 0.94, 1.08]), (1.0, [0.0, 1.0, 1.0])]); return (n, Tf { sx: v[1], sy: v[2], ..plain }, 20); }
            self.land = None;
        }
        let Some(m) = self.mv else { return (n, plain, next) };
        let (t, ms) = (m.elapsed().as_millis() as u64, self.d.move_ms());
        if a.has_poses() {
            let ends = [ms / 5, ms * 46 / 100, ms * 73 / 100, ms];
            if let Some(i) = ends.iter().position(|e| t < *e) { return (i, plain, (ends[i] - t) as u32 + 1); }
        } else if let Some(f) = a.moving(t as f32 / 1000.0) { return (n, f, 33); }
        // over; a reminder plays it twice
        self.mv = None;
        if std::mem::take(&mut self.again) { self.mv = Some(Instant::now()); return (n, plain, 1); }
        (n, plain, next)
    }
    /// Draws what is there now and sets the alarm for the next picture.
    fn go(&mut self) {
        if !self.up { self.tick = None; return; }
        let next = self.paint();
        if next == 0 { self.tick = None; } else if self.tick.as_ref().is_none_or(|t| t.0 != next) { self.tick = Some((next, Timer::new(next, || { with(Pet::go); }))); }
    }
    fn paint(&mut self) -> u32 {
        let (n, tf, next) = self.frame();
        let (dpi, work) = (self.dpi, sys::work_at(self.foot.0, self.foot.1 - 1));
        let q = |v: f32| (v * dpi).round() as i32;
        let dark = sys::dark();
        let (bg, fg, line) = if dark { ("#23252b", 0xeef0f4, "#3a3e47") } else { ("#ffffff", 0x1c1d21, "#d4d6dc") };
        let room = self.room();
        let mut all = room;
        let mut head = room.t + self.art.as_ref().map_or(0, Art::head);
        self.spots.clear();

        let card = self.art.is_none().then(|| {
            let r = Rect::at(self.foot.0 - q(65.0), self.foot.1 - q(74.0), q(130.0), q(74.0));
            head = r.t;
            self.spots.push((r, Spot::Card));
            (r, if self.d.looks.is_empty() { "Right-click me\n› Manage looks\nto add a look" } else { "This look can’t\nbe drawn: pick\nanother one" })
        });
        let pill = self.d.left(now()).map(|ms| {
            let s = (ms + 999) / 1000;
            let t = format!("{}:{:02}", s / 60, s % 60);
            let w = (sys::measure(&t, 12.0 * dpi, true, None).0 / dpi).ceil() + 1.0;
            let r = Rect::at(self.foot.0 - q((w + 74.0) / 2.0), (self.foot.1 + q(4.0)).min(work.b - q(22.0)), q(w + 74.0), q(22.0));
            let stop = Rect::at(r.r - q(43.0), r.t + q(3.0), q(35.0), q(16.0));
            self.spots.push((stop, Spot::Stop));
            all = all.with(r);
            (r, stop, t, w)
        });
        let bubble = self.say.clone().map(|t| {
            let (w, h) = sys::measure(&t, 12.5 * dpi, true, Some(210.0 * dpi));
            let (w, h) = (w.ceil() as i32 + q(24.0), (h.ceil() as i32).min(q(190.0)) + q(14.0));
            let r = Rect::at((self.foot.0 - w / 2).min(work.r - w).max(work.l), (head - h - q(6.0)).max(work.t), w, h);
            self.spots.insert(0, (r, Spot::Bubble));
            all = all.with(r);
            (r, t)
        });

        let Some(mut p) = Pixmap::new((all.r - all.l) as u32, (all.b - all.t) as u32) else { return next };
        if let Some(a) = &self.art { a.put(&mut p, room.l - all.l, room.t - all.t, n, &tf); }
        let mut s = String::new();
        let mut words: Vec<Text> = Vec::new();
        // in hundred-percent pixels, from this picture's corner
        let box4 = |r: &Rect| ((r.l - all.l) as f32 / dpi, (r.t - all.t) as f32 / dpi, (r.r - r.l) as f32 / dpi, (r.b - r.t) as f32 / dpi);
        let mut shape = |r: &Rect, round: f32, fill: &str, edge: &str| { let (x, y, w, h) = box4(r); let _ = write!(s, r#"<rect x="{}" y="{}" width="{}" height="{}" rx="{round}" fill="{fill}" stroke="{edge}"/>"#, x + 0.5, y + 0.5, w - 1.0, h - 1.0); };
        let word = |r: &Rect, pad: (f32, f32), s, px: f32, c, side, wrap| Text { x: (r.l - all.l) as f32 + pad.0 * dpi, y: (r.t - all.t) as f32 + pad.1 * dpi, w: (r.r - r.l) as f32 - 2.0 * pad.0 * dpi, h: (r.b - r.t) as f32 - 2.0 * pad.1 * dpi, s, px: px * dpi, bold: true, c, side, wrap };
        if let Some((r, t)) = &card { shape(r, 14.0, bg, line); words.push(word(r, (6.0, 10.0), t, 12.0, fg, Line::Mid, true)); }
        if let Some((r, t)) = &bubble { shape(r, 10.0, bg, line); words.push(word(r, (11.0, 7.0), t, 12.5, fg, Line::Left, true)); }
        if let Some((r, stop, t, w)) = &pill {
            shape(r, 11.0, "#18181b", "#3f3f46");
            shape(stop, 5.0, "#3f3f46", "#3f3f46");
            words.push(Text { x: (r.l - all.l) as f32 + 25.0 * dpi, w: w * dpi, ..word(r, (0.0, 0.0), t, 12.0, 0xffffff, Line::Left, false) });
            words.push(word(stop, (0.0, 0.0), "Stop", 11.0, 0xffffff, Line::Mid, false));
        }
        if let Some((r, ..)) = &pill { let (x, y, _, h) = box4(r); let _ = write!(s, r##"<g transform="translate({} {})" fill="none" stroke="#fff" stroke-width="1.3" stroke-linecap="round"><circle r="4.8" cy=".6"/><path d="M0 .6V-2M-1.2 -6h2.4"/></g>"##, x + 15.0, y + h / 2.0); }
        if !s.is_empty() {
            if let Some(o) = svg(&format!(r#"<svg xmlns="http://www.w3.org/2000/svg" width="{0}" height="{1}">{s}</svg>"#, p.width(), p.height()), p.width(), p.height(), dpi) { p.draw_pixmap(0, 0, o.as_ref(), &PixmapPaint::default(), Transform::identity(), None); }
            sys::words(&mut p, &words);
        }
        if let Some(d) = std::env::var_os("SCREEN_PET_SHOTS") { // tests: what it looks like
            let d = std::path::PathBuf::from(d);
            let spots: Vec<_> = self.spots.iter().map(|(r, _)| json!([r.l, r.t, r.r, r.b])).collect();
            let _ = p.save_png(d.join("pet.png"));
            let _ = std::fs::write(d.join("pet.json"), json!({ "pic": n, "foot": [self.foot.0, self.foot.1], "corner": [all.l, all.t], "spots": spots, "says": self.say, "looks": self.d.looks.len(), "next": next }).to_string());
        }
        self.win.picture(&p, all.l, all.t);
        next
    }
    /// The alarm for the next switch or Move on the clock.
    fn alarm(&mut self) {
        let t = now();
        let next = [self.d.current(t).1, self.d.slot(t).map(|s| s.1)].into_iter().flatten().min();
        self.wake = next.map(|ms| Timer::new(dots(ms), || { with(Pet::woke); }));
    }
    fn woke(&mut self) {
        if self.up {
            if self.wear() { self.switched = Instant::now(); self.play(); }
            let slot = self.d.slot(now()).map(|s| s.0);
            if slot != self.slot { let had = self.slot.is_some(); self.slot = slot; if had && slot.is_some() && self.drag.is_none() && self.switched.elapsed() > Duration::from_millis(800) { self.play(); } }
        }
        self.alarm();
    }
    /// Something was chosen: everything as it should be now.
    fn refresh(&mut self) {
        if self.up {
            self.stand();
            let first = self.worn.is_none();
            if self.wear() && !first { self.switched = Instant::now(); self.play(); }
            self.go();
        }
        self.slot = self.d.slot(now()).map(|s| s.0);
        self.alarm();
        self.count();
    }
    /// The timer under it: once a second, only while it runs.
    fn count(&mut self) { self.second = self.d.left(now()).map(|ms| Timer::new((ms % 1000) as u32 + 5, second)); }
    fn tell(&mut self, text: &str) {
        sys::notify(text);
        if !self.up { return; }
        self.say = Some(text.into());
        self.quiet = Some(Timer::new(60_000, || { with(|p| { p.quiet = None; p.say = None; p.go(); }); }));
        self.again = !self.d.is("still");
        self.play();
        self.go();
    }
}
fn second() {
    let over = with(|p| { let o = p.d.timer_over(now()); if o.is_none() { p.go(); p.count(); } o }).flatten();
    if let Some(t) = over { with(|p| { p.second = None; p.tell(&t); }); told(); }
}
fn reminders() {
    let due = with(|p| { let t = now(); let l = sys::local(t); let d = p.d.due(t, &l); for x in &d { p.tell(x); } !d.is_empty() });
    if due == Some(true) { told(); }
}
/// The menu by the clock and the Manage window show the same.
fn told() { sys::retray(); page::changed(); complain(); }
/// What couldn't be read or saved, a moment later: never in the middle of something.
fn complain() { if let Some(t) = with(|p| p.d.trouble.take()).flatten() { sys::post(move || sys::boxed(&t)); } }
fn change(f: impl FnOnce(&mut Data)) { with(|p| { f(&mut p.d); p.refresh(); }); told(); }

// ---------- asked for by the Manage window ----------
pub fn page_data() -> Result<Vec<u8>, String> { with(|p| p.d.page()).unwrap_or_else(|| Err("Try again in a moment.".into())) }
pub fn patch(v: &Value) -> Result<(), String> { let r = with(|p| { let r = p.d.patch(v); p.refresh(); r }).unwrap_or(Ok(())); sys::retray(); complain(); r }
pub fn timer(min: f64, label: &str) { with(|p| { if min > 0.0 { p.d.start_timer(now(), min, label); } else { p.d.put("timer", Value::Null); } p.refresh(); }); told(); }
pub fn set_reminders(v: &Value) { with(|p| p.d.put_reminders(v, now())); complain(); }
pub fn set_link(l: &str) { with(|p| p.d.put("link", json!(l))); }

// ---------- menu ----------
type Choice = (f64, &'static str);
const EVERY: [Choice; 9] = [(0.5, "Every 30 seconds"), (1.0, "Every minute"), (2.0, "Every 2 minutes"), (3.0, "Every 3 minutes"), (5.0, "Every 5 minutes"), (10.0, "Every 10 minutes"), (15.0, "Every 15 minutes"), (30.0, "Every 30 minutes"), (60.0, "Every hour")];
const SPEED: [Choice; 4] = [(900.0, "Fast"), (1500.0, "Normal"), (2500.0, "Slow"), (4000.0, "Very slow")];
const SIZES: [(&str, &str); 4] = [("small", "Small"), ("normal", "Normal"), ("large", "Large"), ("xl", "Extra large")];
const TIMES: [u32; 7] = [5, 10, 15, 25, 30, 45, 60];
const REMIND: usize = 1;
const MANAGE: usize = 2;
const LOGIN: usize = 3;
const HIDE: usize = 4;
const QUIT: usize = 5;
const STOP: usize = 6;
const LOOK: usize = 1000;
const TURN: usize = 2000;
const MOVE: usize = 3000;
const FAST: usize = 4000;
const POSE: usize = 5000;
const TIME: usize = 6000;
const SIZE: usize = 7000;
fn turns() -> Vec<Choice> { [(0.0, "Off"), (-1.0, "After each Move, then 1 sec")].into_iter().chain(EVERY).collect() }
fn moves() -> Vec<Choice> { [(0.0, "Only on a switch or double-click"), (-1.0, "All the time (each Move, then 1 sec)")].into_iter().chain(EVERY).collect() }

pub fn lines() -> Vec<Item> {
    let line = |name: &str, id: usize, on: bool| Item { name: name.into(), id, on, ..Default::default() };
    let grey = |name: &str| Item { name: name.into(), grey: true, ..Default::default() };
    let cut = || Item { line: true, ..Default::default() };
    let sub = |name: &str, l: Vec<Item>| Item { name: name.into(), sub: Some(l), ..Default::default() };
    with(|p| {
        let d = &p.d;
        let pick = |l: &[Choice], id: usize, now: f64| l.iter().enumerate().map(|(i, c)| line(c.1, id + i, c.0 == now)).collect::<Vec<_>>();
        let many = d.looks.len() > 1;
        let mut looks: Vec<Item> = d.looks.iter().take(60).enumerate().map(|(i, n)| line(&if n.name.is_empty() { format!("Look {}", i + 1) } else { n.name.chars().take(40).collect() }, LOOK + i, i == d.num("pick") as usize)).collect();
        if looks.is_empty() { looks.push(grey("No looks yet")); }
        let mut turn = pick(&turns(), TURN, d.num("turns"));
        if !many { for i in turn.iter_mut().skip(1) { i.grey = true; } turn.push(cut()); turn.push(grey("Add 2 or more looks first")); }
        let runs = d.left(now()).is_some();
        let mut time: Vec<Item> = TIMES.iter().enumerate().map(|(i, m)| line(&format!("{m} minutes"), TIME + i, false)).collect();
        if runs { time.push(cut()); time.push(line("Stop the timer", STOP, false)); }
        let size = d.get("size").as_str().filter(|s| SIZES.iter().any(|x| x.0 == *s)).unwrap_or("normal");
        vec![
            sub("Looks", looks),
            sub("Switch looks", turn),
            sub("Play moves", pick(&moves(), MOVE, d.num("moveEvery"))),
            sub("Move speed", pick(&SPEED, FAST, d.num("moveMs"))),
            sub("Pose", vec![line("Changing (plays its moves)", POSE, !d.is("still")), line("Static (one pose, nothing moves)", POSE + 1, d.is("still"))]),
            sub(if runs { "Timer (running)" } else { "Timer" }, time),
            line("Reminders…", REMIND, false),
            sub("Size", SIZES.iter().enumerate().map(|(i, s)| line(s.1, SIZE + i, s.0 == size)).collect()),
            cut(),
            line("Manage looks…", MANAGE, false),
            line("Start with my computer", LOGIN, sys::at_login()),
            line(if p.up { "Hide the pet" } else { "Show the pet" }, HIDE, false),
            cut(),
            line("Quit Screen-pet", QUIT, false),
        ]
    }).unwrap_or_default()
}
pub fn picked(id: usize) {
    let (kind, i) = (id / 1000 * 1000, id % 1000);
    match id {
        0 => {}
        REMIND => page::open("remind"),
        MANAGE => page::open("looks"),
        LOGIN => { sys::set_at_login(!sys::at_login()); sys::retray(); }
        HIDE => { let up = with(|p| p.up).unwrap_or(false); show(!up); }
        QUIT => sys::quit(),
        STOP => change(|d| d.put("timer", Value::Null)),
        _ => match kind {
            LOOK => change(|d| d.put("pick", json!(i))),
            TURN => if let Some(c) = turns().get(i) { change(|d| d.put("turns", json!(c.0))) },
            MOVE => if let Some(c) = moves().get(i) { change(|d| d.put("moveEvery", json!(c.0))) },
            FAST => if let Some(c) = SPEED.get(i) { change(|d| d.put("moveMs", json!(c.0))) },
            POSE => change(|d| d.put("still", json!(i == 1))),
            TIME => if let Some(m) = TIMES.get(i) { change(|d| d.start_timer(now(), *m as f64, "")) },
            SIZE => if let Some(s) = SIZES.get(i) { change(|d| d.put("size", json!(s.0))) },
            _ => {}
        },
    }
}
fn menu() { let l = lines(); picked(sys::popup(&l)); }
fn show(on: bool) {
    with(|p| {
        p.up = on;
        if on { p.refresh(); p.win.show(true); } else { p.win.show(false); p.go(); p.worn = None; p.art = None; p.say = None; p.quiet = None; }
    });
    sys::retray();
}
/// Opened again, or its icon was clicked: the pet comes back, with its window.
pub fn open_all() { if with(|p| p.up) == Some(false) { show(true); } page::open("looks"); }

// ---------- pointer ----------
pub fn on(e: Ev) {
    match e {
        Ev::Menu => menu(),
        Ev::Open => open_all(),
        Ev::Changed => { with(Pet::refresh); }
        Ev::Down(x, y) => { with(|p| p.drag = Some(Drag { from: (x, y), foot: p.foot, moved: false })); }
        Ev::Move(x, y) => { with(|p| {
            let Some(d) = &mut p.drag else { return };
            let (dx, dy) = (x - d.from.0, y - d.from.1);
            if !d.moved && dx * dx + dy * dy < 16 { return; }
            let first = !std::mem::replace(&mut d.moved, true);
            let to = (d.foot.0 + dx, d.foot.1 + dy);
            if first { p.mv = None; p.foot = to; p.go(); return; }
            // only its window moves: nothing is drawn again, except what has to stay on the screen
            p.foot = to;
            if p.say.is_some() || p.d.left(now()).is_some() { p.go(); } else { let r = p.room(); let c = if p.art.is_none() { p.go(); return; } else { (r.l, r.t) }; p.win.place(c.0, c.1); }
        }); }
        Ev::Up(x, y) => up(x, y),
        Ev::Lost => if with(|p| p.drag.is_some()) == Some(true) { with(drop_it); },
    }
}
fn drop_it(p: &mut Pet) {
    let Some(d) = p.drag.take() else { return };
    if !d.moved { return; }
    p.d.put("foot", json!([p.foot.0, p.foot.1]));
    let dpi = sys::scale_at(p.foot.0, p.foot.1 - 1);
    if dpi != p.dpi { p.dpi = dpi; }
    if !p.d.is("still") { p.land = Some(Instant::now()); }
    p.refresh();
}
fn up(x: i32, y: i32) {
    let spot = with(|p| {
        if p.drag.as_ref().is_none_or(|d| d.moved) { drop_it(p); p.clicked = None; return None; }
        p.drag = None;
        let s = p.spots.iter().find(|(r, _)| r.has(x, y)).map(|s| s.1);
        if s.is_none() {
            let two = p.clicked.take().is_some_and(|(t, a, b)| t.elapsed() < Duration::from_millis(500) && (a - x).abs() + (b - y).abs() < 12);
            if two { p.play(); } else { p.clicked = Some((Instant::now(), x, y)); }
        }
        s
    }).flatten();
    match spot {
        Some(Spot::Bubble) => { with(|p| { p.say = None; p.quiet = None; p.go(); }); }
        Some(Spot::Stop) => picked(STOP),
        Some(Spot::Card) => menu(),
        None => {}
    }
}

pub fn start(d: Data) {
    let empty = d.looks.is_empty();
    let t = Instant::now();
    let mut p = Pet { d, win: Native::new(), art: None, worn: None, dpi: 1.0, foot: (0, 0), up: true, mv: None, again: false, land: None, drag: None, clicked: None, say: None, spots: Vec::new(), slot: None, switched: t, since: t, tick: None, wake: None, second: None, quiet: None };
    p.refresh();
    p.win.show(true);
    P.set(Some(p));
    sys::tray(open_all, lines, picked);
    reminders();
    complain();
    std::mem::forget(Timer::new(15_000, reminders)); // until the end
    if empty { page::open("looks"); } // the first time: where looks are added
}
/// The day of a moment, as reminders remember it.
pub fn day(year: i32, month: u16, day: u16, hour: u16, min: u16, weekday: u16) -> Local { Local { day: format!("{year}-{month}-{day}"), hour, min, weekday } }
