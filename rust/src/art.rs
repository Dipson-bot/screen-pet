//! A look as pixels: the same drawing as `ownSvg` in ../src/ranky-art.js, made once per pose and then only copied.
use base64::{engine::general_purpose::STANDARD, Engine};
use resvg::{tiny_skia::{FilterQuality, Pixmap, PixmapPaint, Transform}, usvg};
use serde_json::Value;

/// The room a look is drawn in, in hundredths of the pet's size: left, top, width, height. (50, 100) is under its feet.
pub const ROOM: (f32, f32, f32, f32) = (-35.0, -75.0, 170.0, 187.0);
/// Everything in a look stands on this point and is drawn 1.5 times as big.
const FOOT: (f32, f32) = (50.0, 96.0);
const BIG: f32 = 1.5;

/// One frame of something that moves: down, wide, high, brighter, and what is drawn over it.
#[derive(Clone, PartialEq, Debug)]
pub struct Tf { pub dy: f32, pub sx: f32, pub sy: f32, pub light: f32, pub over: String }
impl Default for Tf { fn default() -> Self { Tf { dy: 0.0, sx: 1.0, sy: 1.0, light: 1.0, over: String::new() } } }

pub struct Art {
    /// 1 picture, 4 poses, or the pictures of an animated GIF
    pub pics: Vec<Pixmap>,
    /// how long each GIF picture stays (ms)
    pub gif: Vec<u32>,
    pub scale: f32,
    mv: String,
    tone: String,
    hand: (f32, f32, f32),
}

fn ok(v: &Value) -> Option<&str> {
    let s = v.as_str()?;
    let kind = s.strip_prefix("data:image/")?;
    let end = kind.find([';', ','])?;
    ["png", "gif", "webp", "jpeg", "svg+xml"].contains(&&kind[..end]).then_some(s)
}
fn num(v: &Value) -> f32 { v.as_f64().or_else(|| v.as_str()?.parse().ok()).filter(|n| n.is_finite()).unwrap_or(0.0) as f32 }
fn colour(v: &Value, d: &str) -> String {
    let s = v.as_str().unwrap_or("");
    let hex = s.strip_prefix('#').is_some_and(|h| (3..=8).contains(&h.len()) && h.bytes().all(|c| c.is_ascii_hexdigit()));
    let rgb = s.strip_prefix("rgb(").and_then(|r| r.strip_suffix(')')).is_some_and(|r| r.split(',').count() == 3 && r.split(',').all(|n| !n.is_empty() && n.len() <= 3 && n.bytes().all(|c| c.is_ascii_digit())));
    if hex || rgb { s.into() } else { d.into() }
}
fn esc(s: &str) -> String { s.replace('&', "&amp;").replace('"', "&quot;").replace('<', "&lt;") }
fn image(src: &str, x: f32, y: f32, w: f32, h: f32, more: &str) -> String { format!(r#"<image href="{}" x="{x}" y="{y}" width="{w}" height="{h}" {more}/>"#, esc(src)) }
fn page(inner: &str) -> String {
    let (x, y, w, h) = ROOM;
    format!(r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x} {y} {w} {h}" width="{w}" height="{h}"><g transform="translate({0} {1}) scale({BIG}) translate(-{0} -{1})">{inner}</g></svg>"#, FOOT.0, FOOT.1)
}
pub fn svg(text: &str, w: u32, h: u32, k: f32) -> Option<Pixmap> {
    let mut res = usvg::Resolvers::default();
    res.image_href.resolve_string = Box::new(|_, _, _| None); // pictures inside the drawing only, never a file on this computer
    let tree = usvg::Tree::from_str(text, &usvg::Options::default(), &res).ok()?;
    let mut p = Pixmap::new(w.max(1), h.max(1))?;
    resvg::render(&tree, Transform::from_scale(k, k), &mut p.as_mut());
    Some(p)
}

impl Art {
    /// `px` = the pet's size in pixels, `dpi` = the screen's scaling. Static looks keep one pose.
    pub fn new(it: &Value, still: bool, px: f32, dpi: f32) -> Option<Art> {
        let scale = px / 100.0;
        let mut src = ok(&it["src"])?;
        let mut poses: Option<Vec<&str>> = it["poses"].as_array().filter(|p| p.len() == 3).and_then(|p| p.iter().map(ok).collect());
        let mut stay = it["stay"].as_u64().filter(|n| (1..=4).contains(n) && it["poses"].is_array());
        if still && it["poses"].is_array() { stay = stay.or(Some(1)); }
        let mut mv = it["move"].as_str().filter(|m| ["jump", "ball", "orbit", "sparks"].contains(m)).unwrap_or("power");
        if let Some(n) = stay { if let Some(p) = if n == 1 { Some(src) } else { ok(&it["poses"][n as usize - 2]) } { src = p; poses = None; mv = "power"; } }

        let e = &it["eyes"];
        let eyes: Vec<([f32; 4], &str)> = e["e"].as_array().filter(|a| a.len() == 2).and_then(|a| a.iter().map(|q| Some(([num(&q[0]), num(&q[1]), num(&q[2]), num(&q[3])], ok(&q[4])?))).collect()).unwrap_or_default();
        let (mut mx, mut my, mut d) = (50.0, 40.0, 0.0);
        if let [(a, _), (b, _)] = eyes[..] {
            mx = (a[0] + a[2] / 2.0 + b[0] + b[2] / 2.0) / 2.0;
            my = (a[1] + a[3] / 2.0 + b[1] + b[3] / 2.0) / 2.0;
            d = b[0] + b[2] / 2.0 - a[0] - a[2] / 2.0;
        }
        let hand = if eyes.is_empty() { (28.0, 70.0, 6.0) } else { (mx - 1.75 * d, my + 1.75 * d, (d * 0.55f32).max(4.0)) };
        let parts = ok(&it["body"]).zip(ok(&it["aura"]));

        // what is drawn over every pose: tail, the covered logo, eyes, smile
        let mut over = String::new();
        let t = &it["tail"];
        if let (Some(s), Some(b)) = (ok(&t["src"]), t["box"].as_array().filter(|_| t["piv"].is_array())) {
            if b.len() == 4 { over += &image(s, num(&b[0]), num(&b[1]), num(&b[2]), num(&b[3]), r#"preserveAspectRatio="none""#); }
        }
        if let Some(l) = it["badge"]["logo"].as_array().filter(|l| l.len() == 3) { over += &format!(r#"<circle cx="{}" cy="{}" r="{}" fill="{}"/>"#, num(&l[0]), num(&l[1]), num(&l[2]).max(0.0), colour(&it["badge"]["fill"], "#f6c21c")); }
        if !eyes.is_empty() {
            let lid = colour(&e["lid"], "#111");
            for (q, _) in &eyes { over += &format!(r#"<rect x="{}" y="{}" width="{}" height="{}" rx="{}" fill="{lid}"/>"#, q[0] - q[2] * 0.1, q[1] - q[3] * 0.1, (q[2] * 1.2).max(0.0), (q[3] * 1.2).max(0.0), (q[2] * 0.4).max(0.0)); }
            over += r##"<radialGradient id="g"><stop offset=".6" stop-color="#fff"/><stop offset="1" stop-color="#000"/></radialGradient><mask id="m" maskContentUnits="objectBoundingBox"><rect width="1" height="1" fill="url(#g)"/></mask>"##;
            for (q, s) in &eyes { over += &image(s, q[0], q[1], q[2].max(0.0), q[3].max(0.0), r#"preserveAspectRatio="none" mask="url(#m)""#); }
            let u = d / 11.0;
            over += &format!(r#"<g transform="translate({} {}) scale({u})"><path d="M27 28.4 Q29 30 31 28.4" stroke="{}" stroke-width="1.3" stroke-linecap="round" fill="none"/></g>"#, mx - 29.0 * u, my - 22.5 * u, colour(&e["c"], "#ffe14d"));
        }

        let (w, h) = ((ROOM.2 * scale).round() as u32, (ROOM.3 * scale).round() as u32);
        let done = |p: Pixmap| shadowed(&p, (6.0 * dpi).round() as usize, (4.0 * dpi).round().max(1.0) as usize);
        let one = |s: &str, aura: &str| svg(&page(&format!("{}{}{over}", if aura.is_empty() { String::new() } else { image(aura, 0.0, 0.0, 100.0, 100.0, "") }, image(s, 0.0, 0.0, 100.0, 100.0, ""))), w, h, scale).map(done);
        let base = |pics: Vec<Pixmap>, gif: Vec<u32>, mv: &str| Art { pics, gif, scale, mv: mv.into(), tone: colour(&it["tone"], "#fac724"), hand };
        if let Some(p) = poses {
            let first = parts.map_or((src, ""), |(b, a)| (b, a));
            let aura = first.1;
            let pics: Option<Vec<_>> = [one(first.0, aura)].into_iter().chain(p.iter().map(|s| one(s, aura))).collect();
            return Some(base(pics?, Vec::new(), "poses"));
        }
        if !still && parts.is_none() && src.starts_with("data:image/gif") {
            if let Some((pics, times)) = gif(src, scale, w, h) { return Some(base(pics.into_iter().map(done).collect(), times, mv)); }
        }
        let (s, a) = parts.unwrap_or((src, ""));
        Some(base(vec![one(s, a)?], Vec::new(), mv))
    }
    pub fn has_poses(&self) -> bool { self.mv == "poses" }

    /// The short Move of a look without poses, `t` seconds in. None: it is over.
    pub fn moving(&self, t: f32) -> Option<Tf> {
        let k = t / 1.5;
        if k >= 1.0 { return None; }
        let mut f = Tf::default();
        let tone = &self.tone;
        match self.mv.as_str() {
            "jump" => {
                let v = keys(k, &[(0.0, [0.0, 1.0, 1.0]), (0.12, [0.0, 1.08, 0.9]), (0.3, [-16.0, 0.94, 1.07]), (0.45, [0.0, 1.08, 0.92]), (0.55, [0.0, 1.02, 0.98]), (0.7, [-10.0, 0.96, 1.04]), (0.85, [0.0, 1.06, 0.94]), (1.0, [0.0, 1.0, 1.0])]);
                (f.dy, f.sx, f.sy) = (v[0], v[1], v[2]);
            }
            "ball" => {
                let v = keys(k, &[(0.0, [0.0, 0.1, 0.0]), (0.2, [1.0, 1.0, 0.0]), (0.8, [1.0, 1.15, 0.0]), (1.0, [0.0, 1.6, 0.0])]);
                let (x, y, r) = self.hand;
                f.over = format!(r##"<radialGradient id="t"><stop offset="0" stop-color="#fff"/><stop offset=".35" stop-color="{tone}"/><stop offset="1" stop-color="{tone}" stop-opacity="0"/></radialGradient><g opacity="{}" transform="translate({x} {y}) scale({}) rotate({})"><circle r="{}" fill="url(#t)"/><circle r="{r}" fill="none" stroke="#fff" stroke-width=".9" stroke-dasharray="{} {}"/><circle r="{}" fill="none" stroke="{tone}" stroke-width=".8" stroke-dasharray="{} {}"/></g>"##, v[0], v[1], t * 1200.0 % 360.0, r * 1.9, r * 1.2, r * 0.8, r * 0.6, r * 0.7, r * 0.5);
            }
            "orbit" => {
                let see = (k / 0.15).min((1.0 - k) / 0.15).clamp(0.0, 1.0);
                let balls: String = (0..5).map(|i| { let a = i as f32 * 1.2566; format!(r#"<circle cx="{}" cy="{}" r="4" fill="url(#t)"/>"#, 34.0 * a.cos(), 34.0 * a.sin()) }).collect();
                f.over = format!(r##"<radialGradient id="t"><stop offset="0" stop-color="#fff"/><stop offset=".35" stop-color="{tone}"/><stop offset="1" stop-color="{tone}" stop-opacity="0"/></radialGradient><g opacity="{see}" transform="translate(50 58) rotate({})">{balls}</g>"##, k * 540.0);
            }
            "sparks" => for (i, (x, y)) in [(24, 40), (76, 36), (20, 70), (80, 66), (50, 20), (34, 88)].into_iter().enumerate() {
                let at = t - [0.0, 0.12, 0.25][i % 3];
                if at >= 0.0 && at % 0.5 < 0.25 { f.over += &format!(r##"<path d="M{x} {y} l-2.6 6 h3 l-2.4 6.5 l6.5 -8.2 h-3.2 l2.6 -4.3 z" fill="#fff" stroke="{tone}" stroke-width="1.1" stroke-linejoin="round"/>"##); }
            },
            _ => {
                let v = keys(k, &[(0.0, [0.0, 1.0, 1.0]), (0.35, [0.0, 0.94, 1.06]), (0.55, [-4.0, 1.08, 1.08]), (0.75, [0.0, 1.03, 1.03]), (1.0, [0.0, 1.0, 1.0])]);
                (f.dy, f.sx, f.sy) = (v[0], v[1], v[2]);
                f.light = keys(k, &[(0.0, [1.0, 0.0, 0.0]), (0.35, [1.25, 0.0, 0.0]), (0.55, [1.6, 0.0, 0.0]), (0.75, [1.3, 0.0, 0.0]), (1.0, [1.0, 0.0, 0.0])])[0];
                for late in [0.0, 0.35] {
                    let b = (t - late) / 1.1;
                    if (0.0..1.0).contains(&b) { f.over += &format!(r#"<circle cx="50" cy="60" r="{}" fill="none" stroke="{tone}" stroke-width="{}" opacity="{}"/>"#, 30.0 * (0.35 + 1.35 * b), 3.0 * (0.35 + 1.35 * b), 0.95 * (1.0 - b)); }
                }
            }
        }
        Some(f)
    }
    /// Draws picture `n` in `to`, its room's corner at (x, y).
    pub fn put(&self, to: &mut Pixmap, x: i32, y: i32, n: usize, f: &Tf) {
        let Some(pic) = self.pics.get(n).or(self.pics.first()) else { return };
        let s = self.scale;
        if *f == Tf::default() { to.draw_pixmap(x, y, pic.as_ref(), &PixmapPaint::default(), Transform::identity(), None); return; }
        let (fx, fy) = ((FOOT.0 - ROOM.0) * s, (FOOT.1 - ROOM.1) * s);
        let bright = (f.light > 1.01).then(|| { let mut p = pic.clone(); lit(&mut p, f.light); p });
        let t = Transform::from_row(f.sx, 0.0, 0.0, f.sy, x as f32 + fx * (1.0 - f.sx), y as f32 + fy * (1.0 - f.sy) + f.dy * BIG * s);
        to.draw_pixmap(0, 0, bright.as_ref().unwrap_or(pic).as_ref(), &PixmapPaint { quality: FilterQuality::Bilinear, ..Default::default() }, t, None);
        if f.over.is_empty() { return; }
        if let Some(o) = svg(&page(&f.over), pic.width(), pic.height(), s) { to.draw_pixmap(x, y, o.as_ref(), &PixmapPaint::default(), Transform::identity(), None); }
    }
    /// How far down its room the head starts (pixels).
    pub fn head(&self) -> i32 { let Some(p) = self.pics.first() else { return 0 }; p.data().chunks_exact(4).position(|c| c[3] > 150).map_or(0, |i| (i / p.width() as usize) as i32) }
}

/// Between these moments, easing in and out of each.
pub fn keys(k: f32, all: &[(f32, [f32; 3])]) -> [f32; 3] {
    let i = all.iter().rposition(|a| a.0 <= k).unwrap_or(0);
    let (a, b) = (all[i], all[(i + 1).min(all.len() - 1)]);
    let t = if b.0 > a.0 { ((k - a.0) / (b.0 - a.0)).clamp(0.0, 1.0) } else { 0.0 };
    let t = t * t * (3.0 - 2.0 * t);
    std::array::from_fn(|n| a.1[n] + (b.1[n] - a.1[n]) * t)
}
fn lit(p: &mut Pixmap, k: f32) {
    let k = (k * 256.0) as u32;
    for c in p.data_mut().chunks_exact_mut(4) { let a = c[3] as u32; for v in &mut c[..3] { *v = (*v as u32 * k >> 8).min(a) as u8; } }
}
/// The pictures of a GIF, each drawn over the one before as the file asks. None: a single picture.
/// shortcut: animated WebP shows its first picture only, add a decoder if people use them.
fn gif(src: &str, scale: f32, w: u32, h: u32) -> Option<(Vec<Pixmap>, Vec<u32>)> {
    let bytes = STANDARD.decode(src.split_once(";base64,")?.1.trim()).ok()?;
    let mut o = gif::DecodeOptions::new();
    o.set_color_output(gif::ColorOutput::RGBA);
    let mut d = o.read_info(&bytes[..]).ok()?;
    let (gw, gh) = (d.width() as usize, d.height() as usize);
    if gw * gh == 0 || gw * gh > 16_000_000 { return None; }
    let mut on = Pixmap::new(gw as u32, gh as u32)?;
    let k = (100.0 * BIG * scale) / gw.max(gh) as f32;
    let at = |v: f32, foot: f32, start: f32| (foot + (v - foot) * BIG - start) * scale;
    let (x, y) = (at(50.0, FOOT.0, ROOM.0) - gw as f32 * k / 2.0, at(50.0, FOOT.1, ROOM.1) - gh as f32 * k / 2.0);
    let most = (40_000_000 / (w * h * 4).max(1)).clamp(8, 240) as usize & !1; // 40 MB of pictures at most
    let (mut count, mut step) = (0usize, 1usize); // a longer one: every second picture, then every fourth…
    let (mut pics, mut times): (Vec<Pixmap>, Vec<u32>) = (Vec::new(), Vec::new());
    while let Ok(Some(f)) = d.read_next_frame() {
        let before = (f.dispose == gif::DisposalMethod::Previous).then(|| on.clone());
        let (l, t, fw, fh) = (f.left as usize, f.top as usize, f.width as usize, f.height as usize);
        let px = on.data_mut();
        for r in 0..fh.min(gh.saturating_sub(t)) { for c in 0..fw.min(gw.saturating_sub(l)) {
            let i = (r * fw + c) * 4;
            if f.buffer.get(i + 3).is_some_and(|a| *a > 0) { let o = ((t + r) * gw + l + c) * 4; px[o..o + 3].copy_from_slice(&f.buffer[i..i + 3]); px[o + 3] = 255; }
        } }
        let ms = if f.delay < 2 { 100 } else { f.delay as u32 * 10 }; // as browsers do
        if pics.len() == most {
            let mut i = 0;
            pics.retain(|_| { i += 1; i % 2 == 1 });
            times = times.chunks(2).map(|c| c.iter().sum()).collect();
            step *= 2;
        }
        if count % step == 0 {
            let mut p = Pixmap::new(w, h)?;
            p.draw_pixmap(0, 0, on.as_ref(), &PixmapPaint { quality: FilterQuality::Bilinear, ..Default::default() }, Transform::from_row(k, 0.0, 0.0, k, x, y), None);
            pics.push(p);
            times.push(ms);
        } else if let Some(t) = times.last_mut() { *t += ms; }
        count += 1;
        match f.dispose {
            gif::DisposalMethod::Background => { let px = on.data_mut(); for r in t..(t + fh).min(gh) { px[(r * gw + l.min(gw)) * 4..(r * gw + (l + fw).min(gw)) * 4].fill(0); } }
            gif::DisposalMethod::Previous => if let Some(b) = before { on = b; },
            _ => {}
        }
    }
    (pics.len() > 1).then_some((pics, times))
}

/// A soft shadow under it, with three box blurs.
fn shadowed(art: &Pixmap, dy: usize, r: usize) -> Pixmap {
    let (w, h) = (art.width() as usize, art.height() as usize);
    let mut a = vec![0f32; w * h];
    for y in dy..h { for x in 0..w { a[y * w + x] = art.data()[((y - dy) * w + x) * 4 + 3] as f32; } }
    let mut t = vec![0f32; w * h];
    let n = (2 * r + 1) as f32;
    for _ in 0..3 {
        for (count, len, step, next) in [(h, w, 1usize, w), (w, h, w, 1usize)] {
            for line in 0..count {
                let at = |i: usize| line * next + i * step;
                let mut sum: f32 = (0..=r.min(len - 1)).map(|i| a[at(i)]).sum();
                for i in 0..len {
                    t[at(i)] = sum / n;
                    if i + r + 1 < len { sum += a[at(i + r + 1)]; }
                    if i >= r { sum -= a[at(i - r)]; }
                }
            }
            std::mem::swap(&mut a, &mut t);
        }
    }
    let mut out = art.clone();
    for (p, s) in out.data_mut().chunks_exact_mut(4).zip(&a) { p[3] = (p[3] as f32 + s * 0.28 * (255 - p[3]) as f32 / 255.0).round().min(255.0) as u8; }
    out
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use serde_json::json;
    /// A plain square of one colour.
    pub fn square(rgb: [u8; 3]) -> String {
        let mut p = Pixmap::new(40, 40).unwrap();
        for c in p.data_mut().chunks_exact_mut(4) { c.copy_from_slice(&[rgb[0], rgb[1], rgb[2], 255]); }
        format!("data:image/png;base64,{}", STANDARD.encode(p.encode_png().unwrap()))
    }
    fn mid(p: &Pixmap) -> [u8; 4] { let c = p.pixel(p.width() / 2, p.height() * 3 / 5).unwrap(); [c.red(), c.green(), c.blue(), c.alpha()] }
    #[test]
    fn four_poses_one_pose_and_static() {
        let it = json!({ "src": square([255, 0, 0]), "poses": [square([0, 255, 0]), square([0, 0, 255]), square([9, 9, 9])] });
        let a = Art::new(&it, false, 130.0, 1.0).unwrap();
        assert!(a.has_poses() && a.pics.len() == 4);
        assert_eq!((mid(&a.pics[0]), mid(&a.pics[2])), ([255, 0, 0, 255], [0, 0, 255, 255]));
        let mut one = it.clone();
        one["stay"] = json!(3);
        let b = Art::new(&one, false, 130.0, 1.0).unwrap();
        assert_eq!((b.pics.len(), mid(&b.pics[0])), (1, [0, 0, 255, 255]));
        assert_eq!(mid(&Art::new(&it, true, 130.0, 1.0).unwrap().pics[0]), [255, 0, 0, 255]);
    }
    #[test]
    fn eyes_are_drawn_over_the_face() {
        let it = json!({ "src": square([255, 0, 0]), "eyes": { "lid": "#000", "c": "#fff", "e": [[30, 30, 10, 10, square([0, 0, 255])], [60, 30, 10, 10, square([0, 0, 255])]] } });
        let a = Art::new(&it, false, 200.0, 1.0).unwrap();
        // the middle of the left eye: (35, 35) in the look
        let at = |v: f32, foot: f32, s: f32| ((foot + (v - foot) * BIG - s) * a.scale) as u32;
        let c = a.pics[0].pixel(at(35.0, FOOT.0, ROOM.0), at(35.0, FOOT.1, ROOM.1)).unwrap();
        assert!(c.blue() > 200 && c.red() < 40, "{c:?}");
    }
    #[test]
    fn every_move_starts_and_ends_and_stays_in_its_room() {
        for mv in ["power", "jump", "ball", "orbit", "sparks"] {
            let a = Art::new(&json!({ "src": square([200, 0, 0]), "move": mv }), false, 90.0, 1.0).unwrap();
            assert!(a.moving(1.6).is_none());
            for i in 0..15 {
                let f = a.moving(i as f32 / 10.0).unwrap();
                let mut p = Pixmap::new(a.pics[0].width(), a.pics[0].height()).unwrap();
                a.put(&mut p, 0, 0, 0, &f);
                assert!(p.data().chunks_exact(4).filter(|c| c[3] == 255).count() > 5000, "{mv} {i}");
            }
            assert_ne!(a.moving(0.6).unwrap(), Tf::default(), "{mv}");
        }
    }
    #[test]
    fn a_gif_plays() {
        let mut b = Vec::new();
        { let mut e = gif::Encoder::new(&mut b, 8, 8, &[255, 0, 0, 0, 0, 255]).unwrap(); for c in 0..2 { let mut f = gif::Frame::from_indexed_pixels(8, 8, vec![c; 64], None); f.delay = 20; e.write_frame(&f).unwrap(); } }
        let it = json!({ "src": format!("data:image/gif;base64,{}", STANDARD.encode(b)) });
        let a = Art::new(&it, false, 100.0, 1.0).unwrap();
        assert_eq!((a.pics.len(), a.gif.clone(), mid(&a.pics[0]), mid(&a.pics[1])), (2, vec![200, 200], [255, 0, 0, 255], [0, 0, 255, 255]));
        assert_eq!(Art::new(&it, true, 100.0, 1.0).unwrap().pics.len(), 1);
    }
    #[test]
    fn a_broken_look_is_no_look() {
        assert!(Art::new(&json!({}), false, 90.0, 1.0).is_none());
        assert!(Art::new(&json!({ "src": "https://example.com/a.png" }), false, 90.0, 1.0).is_none());
        assert!(Art::new(&json!({ "src": "data:image/png;base64,AAAA", "eyes": { "e": [1, 2] }, "tail": 3, "tone": "red\"" }), false, 90.0, 1.0).is_some());
    }
}
