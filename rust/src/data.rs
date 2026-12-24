//! What is kept: settings in pet.json, looks in looks.jsonl (one look per line). A looks file is easily 20 MB, so only a
//! short note per look stays in memory; the look that is worn is read when it is needed.
use serde_json::{json, Map, Value};
use std::{fs, hash::{DefaultHasher, Hash, Hasher}, io::{self, BufRead, BufReader, ErrorKind, Read, Seek, SeekFrom, Write}, path::{Path, PathBuf}, time::Duration};

pub struct Note { pub name: String, pub day: bool, pub key: u64, at: u64, len: usize }
pub struct Data { pub dir: PathBuf, set: Map<String, Value>, pub looks: Vec<Note>,
    /// what couldn't be read at the start: then nothing is written over it
    locked: Option<String>,
    /// for the person, once
    pub trouble: Option<String> }
/// Also the keys the page is told about.
const KEPT: [&str; 12] = ["pick", "lists", "listOn", "turns", "moveMs", "moveEvery", "size", "still", "guided", "link", "timer", "reminders"];

fn defaults() -> Map<String, Value> {
    let v = json!({ "pick": 0, "lists": [], "listOn": -1, "turns": 0, "moveMs": 4000, "moveEvery": 0, "size": "normal", "still": false, "guided": false, "link": "", "timer": null, "reminders": [], "foot": null });
    v.as_object().unwrap().clone()
}
/// Whole or not at all, also when the power goes.
fn write(f: &Path, b: &[u8]) -> io::Result<()> { let t = f.with_extension("tmp"); { let mut o = fs::File::create(&t)?; o.write_all(b)?; o.sync_all()?; } patient(|| fs::rename(&t, f)) }
/// Another program (a backup, a virus scanner) may hold a file for a moment.
fn patient<T>(f: impl Fn() -> io::Result<T>) -> io::Result<T> {
    for _ in 0..4 { match f() { Err(e) if e.kind() != ErrorKind::NotFound => std::thread::sleep(Duration::from_millis(150)), r => return r } }
    f()
}
/// None: there is no such file.
fn load(f: &Path) -> io::Result<Option<Vec<u8>>> { match patient(|| fs::read(f)) { Err(e) if e.kind() == ErrorKind::NotFound => Ok(None), r => r.map(Some) } }
/// JavaScript may cut a text in the middle of an emoji and writes that as half a pair, which isn't text: a "?" sign then.
pub fn parse(b: &[u8]) -> Option<Value> {
    if let Ok(v) = serde_json::from_slice(b) { return Some(v); }
    let half = |i: usize| (b.get(i..i + 2)? == b"\\u").then(|| u16::from_str_radix(std::str::from_utf8(b.get(i + 2..i + 6)?).ok()?, 16).ok()).flatten();
    let (mut out, mut i) = (Vec::with_capacity(b.len()), 0);
    while i < b.len() {
        let n = match half(i) {
            _ if b[i] != b'\\' => 1,
            Some(0xd800..=0xdbff) if matches!(half(i + 6), Some(0xdc00..=0xdfff)) => 12,
            Some(0xd800..=0xdfff) => { out.extend(b"\\ufffd"); i += 6; continue; }
            _ => 2,
        };
        out.extend(&b[i..(i + n).min(b.len())]);
        i += n;
    }
    serde_json::from_slice(&out).ok()
}
fn note(line: &[u8], at: u64) -> Option<Note> {
    let v: Value = serde_json::from_slice(line).ok()?;
    let mut h = DefaultHasher::new();
    line.hash(&mut h);
    Some(Note { name: v["name"].as_str().unwrap_or("").into(), day: v["day"].as_bool().unwrap_or(false), key: h.finish(), at, len: line.len() })
}

impl Data {
    pub fn open(dir: PathBuf) -> Data {
        let _ = fs::create_dir_all(&dir);
        let mut d = Data { dir, set: defaults(), looks: Vec::new(), locked: None, trouble: None };
        if let Err(e) = d.read() { let t = format!("Your looks and settings couldn't be read ({e}). They are still there: close the program that uses them, then quit and start Screen-pet again. Until then nothing is saved."); d.locked = Some(t.clone()); d.trouble = Some(t); }
        d
    }
    fn read(&mut self) -> io::Result<()> {
        let mine = self.dir.join("pet.json");
        let set = match load(&mine)? { Some(b) => { let v = parse(&b).filter(Value::is_object); if v.is_none() { let _ = fs::rename(&mine, self.dir.join("pet.bad")); } v } None => None };
        let had = self.index()?;
        if let Some(Value::Object(s)) = set { for (k, v) in s { self.set.insert(k, v); } return Ok(()); }
        // the first start after the version before this one: its looks and settings come along, its file stays as it was
        let Some(b) = load(&self.dir.join("screen-pet.json"))? else { return Ok(()) };
        let Some(Value::Object(mut old)) = parse(&b) else { return Ok(()) };
        drop(b);
        let list = old.remove("list").and_then(|l| match l { Value::Array(a) => Some(a), _ => None }).unwrap_or_default();
        if old.get("pos").is_some_and(Value::is_object) { self.set.insert("pos".into(), old["pos"].clone()); } // its window's corner: pet.rs makes a place of it
        for k in KEPT { if let Some(v) = old.remove(k) { self.set.insert(k.into(), v); } }
        if !had { self.put_looks(&list)?; } // never over looks of this version
        self.save();
        Ok(())
    }
    pub fn get(&self, k: &str) -> &Value { self.set.get(k).unwrap_or(&Value::Null) }
    pub fn num(&self, k: &str) -> f64 { self.get(k).as_f64().unwrap_or(0.0) }
    pub fn is(&self, k: &str) -> bool { self.get(k).as_bool().unwrap_or(false) }
    pub fn put(&mut self, k: &str, v: Value) { if self.get(k) != &v { self.set.insert(k.into(), v); self.save(); } }
    fn save(&mut self) {
        let r = match &self.locked { Some(t) => Err(t.clone()), None => write(&self.dir.join("pet.json"), Value::Object(self.set.clone()).to_string().as_bytes()).map_err(|e| format!("That couldn't be saved: {e}")) };
        if let Err(t) = r { self.trouble = Some(t); }
    }

    fn file(&self) -> PathBuf { self.dir.join("looks.jsonl") }
    /// false: there is no such file yet.
    fn index(&mut self) -> io::Result<bool> {
        self.looks.clear();
        let f = match patient(|| fs::File::open(self.file())) { Err(e) if e.kind() == ErrorKind::NotFound => return Ok(false), r => r? };
        let (mut r, mut at, mut line) = (BufReader::new(f), 0u64, Vec::new());
        loop {
            line.clear();
            let n = r.read_until(b'\n', &mut line)?;
            if n == 0 { return Ok(true); }
            if let Some(x) = note(line.strip_suffix(b"\n").unwrap_or(&line), at) { self.looks.push(x); }
            at += n as u64;
        }
    }
    fn put_looks(&mut self, list: &[Value]) -> io::Result<()> {
        if let Some(t) = &self.locked { return Err(io::Error::other(t.clone())); }
        let (mut b, mut notes) = (Vec::new(), Vec::new());
        for x in list.iter().filter(|x| x.is_object()) {
            let at = b.len();
            serde_json::to_writer(&mut b, x)?;
            notes.extend(note(&b[at..], at as u64));
            b.push(b'\n');
        }
        write(&self.file(), &b)?;
        self.looks = notes;
        Ok(())
    }
    pub fn look(&self, i: usize) -> Option<Value> {
        let n = self.looks.get(i)?;
        let mut f = fs::File::open(self.file()).ok()?;
        f.seek(SeekFrom::Start(n.at)).ok()?;
        let mut b = vec![0; n.len];
        f.read_exact(&mut b).ok()?;
        serde_json::from_slice(&b).ok()
    }
    /// Everything the Manage window shows, as text (the looks are copied as they are in the file).
    pub fn page(&self) -> Result<Vec<u8>, String> {
        if let Some(t) = &self.locked { return Err(t.clone()); }
        let rest: Map<String, Value> = KEPT.iter().map(|k| (k.to_string(), self.get(k).clone())).collect();
        let looks = if self.looks.is_empty() { Vec::new() } else { patient(|| fs::read(self.file())).map_err(|e| format!("The looks couldn't be read: {e}"))? };
        let mut b = Vec::with_capacity(looks.len() + 4096);
        b.extend(b"{\"list\":[");
        for (i, n) in self.looks.iter().enumerate() {
            let Some(l) = looks.get(n.at as usize..n.at as usize + n.len) else { return Err("The looks file was changed by something else. Quit and start Screen-pet again.".into()) };
            if i > 0 { b.push(b','); }
            b.extend(l);
        }
        b.extend(b"],");
        b.extend(&Value::Object(rest).to_string().as_bytes()[1..]);
        Ok(b)
    }
    /// From the Manage window: only these keys.
    pub fn patch(&mut self, p: &Value) -> Result<(), String> {
        if let Some(l) = p["list"].as_array() { self.put_looks(l).map_err(|e| e.to_string())?; }
        for k in KEPT.iter().take(9) { if let Some(v) = p.get(*k) { self.set.insert(k.to_string(), v.clone()); } }
        let pick = (self.num("pick").max(0.0) as usize).min(self.looks.len().saturating_sub(1));
        self.set.insert("pick".into(), json!(pick));
        self.save();
        Ok(())
    }

    pub fn px(&self) -> f32 { match self.get("size").as_str() { Some("small") => 90.0, Some("large") => 190.0, Some("xl") => 260.0, _ => 130.0 } }
    pub fn move_ms(&self) -> u64 { let m = self.num("moveMs"); if (300.0..=20000.0).contains(&m) { m as u64 } else { 4000 } }
    /// Every how many ms something set to `v` happens: 0 = never, -1 = after each Move and a second.
    fn every(&self, v: f64) -> u64 { if v == -1.0 { self.move_ms() + 1000 } else if v > 0.0 { ((v * 60000.0) as u64).max(1000) } else { 0 } }
    /// The look to wear now, and when to look again (ms from now). On the clock while taking turns, else the picked one.
    pub fn current(&self, now: i64) -> (Option<usize>, Option<u64>) {
        let n = self.looks.len();
        if n == 0 { return (None, None); }
        let mut ch: Vec<usize> = (0..n).filter(|i| self.looks[*i].day).collect();
        if ch.is_empty() { ch = (0..n).collect(); }
        let ms = self.every(self.num("turns"));
        if ms > 0 && ch.len() > 1 { return (Some(ch[(now as u64 / ms) as usize % ch.len()]), Some(ms - now as u64 % ms)); }
        (Some((self.num("pick").max(0.0) as usize).min(n - 1)), None)
    }
    /// The slot Moves are in now, and how long it lasts (ms). None: only on a switch or a double-click.
    pub fn slot(&self, now: i64) -> Option<(u64, u64)> {
        let e = if self.is("still") { 0 } else { self.every(self.num("moveEvery")) };
        (e > 0).then(|| (now as u64 / e, e - now as u64 % e))
    }

    // ---------- timer and reminders ----------
    pub fn start_timer(&mut self, now: i64, min: f64, label: &str) {
        let min = min.min(1440.0);
        let label: String = if label.is_empty() { format!("{min} minutes are up!") } else { label.chars().take(120).collect() };
        self.put("timer", json!({ "end": now + (min * 60000.0) as i64, "min": min, "label": label }));
    }
    /// ms left, None = no timer
    pub fn left(&self, now: i64) -> Option<i64> { Some((self.get("timer")["end"].as_f64()? as i64 - now).max(0)) }
    /// What to say if the timer just ended.
    pub fn timer_over(&mut self, now: i64) -> Option<String> {
        if self.left(now)? > 0 { return None; }
        let t = self.get("timer")["label"].as_str().filter(|l| !l.is_empty()).unwrap_or("Time is up!").to_string();
        self.put("timer", Value::Null);
        Some(t)
    }
    pub fn put_reminders(&mut self, list: &Value, now: i64) {
        let s = |v: &Value, d: &str, n: usize| v.as_str().filter(|s| !s.is_empty()).unwrap_or(d).chars().take(n).collect::<String>();
        let all: Vec<Value> = list.as_array().into_iter().flatten().take(50).enumerate().map(|(i, r)| json!({
            "id": s(&r["id"], &format!("{now}-{i}"), 40), "text": s(&r["text"], "Reminder", 200),
            "h": r["h"].as_f64().unwrap_or(0.0).clamp(0.0, 23.0) as i64, "m": r["m"].as_f64().unwrap_or(0.0).clamp(0.0, 59.0) as i64,
            "repeat": r["repeat"].as_str().filter(|x| ["once", "daily", "weekdays"].contains(x)).unwrap_or("once"),
            "at": r["at"].as_f64().unwrap_or(0.0) as i64, "last": s(&r["last"], "", 20), "off": r["off"].as_bool().unwrap_or(false) })).collect();
        self.put("reminders", json!(all));
    }
    /// The reminders due now. `t` = the local time.
    pub fn due(&mut self, now: i64, t: &Local) -> Vec<String> {
        let mut say = Vec::new();
        let mut all = self.get("reminders").as_array().cloned().unwrap_or_default();
        let mins = t.hour as i64 * 60 + t.min as i64;
        for r in all.iter_mut().filter(|r| r["off"] != true) {
            let text = r["text"].as_str().unwrap_or("Reminder").to_string();
            let kind = r["repeat"].as_str().unwrap_or("once").to_string();
            if kind == "once" {
                if r["at"].as_f64().is_some_and(|a| a > 0.0 && now >= a as i64) { say.push(text); r["off"] = json!(true); }
                continue;
            }
            if kind == "weekdays" && !(1..=5).contains(&t.weekday) { continue; }
            let at = r["h"].as_i64().unwrap_or(0) * 60 + r["m"].as_i64().unwrap_or(0);
            // a missed one (computer asleep) still comes within the hour
            if mins >= at && mins - at < 60 && r["last"] != json!(t.day) { r["last"] = json!(t.day); say.push(text); }
        }
        if !say.is_empty() {
            all.retain(|r| !(r["off"] == true && r["repeat"] == "once" && now - r["at"].as_f64().unwrap_or(0.0) as i64 > 86_400_000));
            self.put("reminders", json!(all));
        }
        say
    }
}
pub struct Local { pub day: String, pub hour: u16, pub min: u16, pub weekday: u16 }

/// Where to download a looks file from: a Google Drive share link becomes its download link.
pub fn looks_url(link: &str) -> Result<String, &'static str> {
    let raw = link.trim();
    let Some((kind, rest)) = raw.split_once("://") else { return Err("That isn’t a link.") };
    if !kind.eq_ignore_ascii_case("https") && !kind.eq_ignore_ascii_case("http") { return Err("Use an https link."); }
    let host = rest.split(['/', '?', '#']).next().unwrap_or("").to_ascii_lowercase();
    if host.is_empty() || raw.chars().any(|c| c.is_whitespace() || c.is_control()) { return Err("That isn’t a link."); }
    let id = ["/file/d/", "?id=", "&id="].iter().find_map(|k| { let s = &raw[raw.find(k)? + k.len()..]; let s = &s[..s.find(|c: char| !c.is_ascii_alphanumeric() && c != '-' && c != '_').unwrap_or(s.len())]; (s.len() >= 20).then_some(s) });
    Ok(match id { Some(id) if host == "google.com" || host.ends_with(".google.com") => format!("https://drive.usercontent.google.com/download?id={id}&export=download&confirm=t"), _ => raw.into() })
}
/// A Google Drive file link in the copied text, nothing else from the clipboard.
pub fn drive_link(text: &str) -> String {
    text.split_whitespace().find(|w| w.starts_with("https://drive.google.com/") && looks_url(w).is_ok_and(|u| u.starts_with("https://drive.usercontent"))).map(|w| w.chars().take(500).collect()).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    pub fn dir(n: &str) -> PathBuf { let d = std::env::temp_dir().join(format!("screen-pet-test-{n}-{}", std::process::id())); let _ = fs::remove_dir_all(&d); fs::create_dir_all(&d).unwrap(); d }
    fn t(day: &str, hour: u16, min: u16, weekday: u16) -> Local { Local { day: day.into(), hour, min, weekday } }
    #[test]
    fn the_old_file_comes_along_and_stays() {
        let d = dir("old");
        let old = json!({ "list": [{ "src": "data:a", "name": "One \"é\"" }, { "src": "data:b", "name": "Two", "day": true }], "pick": 1, "turns": 5, "size": "large", "lists": [{ "name": "L", "marks": ["x"] }], "pos": { "x": 1, "y": 2 }, "hidden": true }).to_string();
        fs::write(d.join("screen-pet.json"), &old).unwrap();
        for _ in 0..2 { // the second time from its own files
            let x = Data::open(d.clone());
            assert_eq!((x.looks.len(), x.px(), x.num("turns"), x.num("pick")), (2, 190.0, 5.0, 1.0));
            assert_eq!(x.look(0).unwrap()["name"], "One \"é\"");
            assert!(x.looks[1].day && x.look(2).is_none());
            let p: Value = serde_json::from_slice(&x.page().unwrap()).unwrap();
            assert_eq!((p["list"][1]["src"].as_str(), p["lists"][0]["name"].as_str(), p["moveMs"].as_i64()), (Some("data:b"), Some("L"), Some(4000)));
        }
        assert_eq!(fs::read_to_string(d.join("screen-pet.json")).unwrap(), old);
        fs::remove_dir_all(d).unwrap();
    }
    #[test]
    fn looks_are_never_lost() {
        let d = dir("safe");
        // half an emoji, as JavaScript writes it, next to a whole one and a written-out backslash
        fs::write(d.join("screen-pet.json"), r#"{"list":[{"src":"a","name":"x\ud83d"},{"src":"b","name":"\ud83d\ude00 \\ud83d"}],"size":"large"}"#).unwrap();
        let mut x = Data::open(d.clone());
        assert_eq!((x.looks[0].name.as_str(), x.looks[1].name.as_str(), x.px()), ("x\u{fffd}", "😀 \\ud83d", 190.0));
        x.patch(&json!({ "list": [{ "src": "new" }], "size": "small" })).unwrap();
        // settings cut off by a power cut: the new looks stay, not the old version's
        fs::write(d.join("pet.json"), "").unwrap();
        let x = Data::open(d.clone());
        assert_eq!((x.looks.len(), x.look(0).unwrap()["src"].as_str()), (1, Some("new")));
        // looks that can't be read are not written over
        fs::remove_file(d.join("looks.jsonl")).unwrap();
        fs::create_dir(d.join("looks.jsonl")).unwrap();
        let mut x = Data::open(d.clone());
        assert!(x.trouble.is_some() && x.page().is_err() && x.patch(&json!({ "list": [] })).is_err());
        fs::remove_dir_all(d).unwrap();
    }
    #[test]
    fn a_change_from_the_page() {
        let d = dir("patch");
        let mut x = Data::open(d.clone());
        assert_eq!(serde_json::from_slice::<Value>(&x.page().unwrap()).unwrap()["list"], json!([]));
        x.patch(&json!({ "list": [{ "src": "a" }, { "src": "b" }], "pick": 9, "link": "no", "foot": [1, 2] })).unwrap();
        assert_eq!((x.num("pick"), x.get("link"), x.get("foot")), (1.0, &json!(""), &Value::Null));
        x.patch(&json!({ "list": [] })).unwrap();
        assert_eq!((x.num("pick"), x.current(0).0), (0.0, None));
        assert!(Data::open(d.clone()).looks.is_empty());
        fs::remove_dir_all(d).unwrap();
    }
    #[test]
    fn turns_on_the_clock() {
        let d = dir("turns");
        let mut x = Data::open(d.clone());
        x.patch(&json!({ "list": [{ "src": "a" }, { "src": "b", "day": true }, { "src": "c", "day": true }], "pick": 0, "turns": 0.5 })).unwrap();
        assert_eq!((x.current(0), x.current(30_000), x.current(59_000)), ((Some(1), Some(30_000)), (Some(2), Some(30_000)), (Some(2), Some(1000))));
        x.patch(&json!({ "turns": -1, "moveMs": 1500, "moveEvery": 1 })).unwrap();
        assert_eq!((x.current(2500).0, x.slot(61_000)), (Some(2), Some((1, 59_000))));
        x.patch(&json!({ "turns": 0, "still": true })).unwrap();
        assert_eq!((x.current(99_000), x.slot(0)), ((Some(0), None), None));
        fs::remove_dir_all(d).unwrap();
    }
    #[test]
    fn timer_and_reminders() {
        let d = dir("time");
        let mut x = Data::open(d.clone());
        x.start_timer(1000, 5.0, "");
        assert_eq!((x.left(2000), x.timer_over(2000)), (Some(299_000), None));
        assert_eq!((x.timer_over(301_000), x.left(301_000)), (Some("5 minutes are up!".into()), None));
        x.put_reminders(&json!([{ "text": "Tea", "h": 9, "m": 30, "repeat": "daily" }, { "text": "Work", "h": 9, "m": 0, "repeat": "weekdays" }, { "text": "Call", "repeat": "once", "at": 5000 }, { "text": "Off", "h": 9, "m": 0, "repeat": "daily", "off": true }]), 0);
        assert_eq!(x.due(10, &t("a", 9, 29, 6)), Vec::<String>::new());
        assert_eq!(x.due(5000, &t("a", 9, 30, 6)), ["Tea", "Call"]);
        assert_eq!(x.due(6000, &t("a", 9, 31, 6)), Vec::<String>::new());
        assert_eq!(x.due(7000, &t("b", 9, 59, 1)), ["Tea", "Work"]);
        assert_eq!(x.due(90_000_000_000, &t("c", 11, 0, 2)), Vec::<String>::new());
        assert_eq!(x.due(90_000_000_000, &t("c", 9, 30, 2)).len(), 2);
        assert_eq!(x.get("reminders").as_array().unwrap().len(), 3); // the past one-off is gone
        fs::remove_dir_all(d).unwrap();
    }
    #[test]
    fn links() {
        let id = "a1B2c3D4e5F6g7H8i9J0_-";
        let want = format!("https://drive.usercontent.google.com/download?id={id}&export=download&confirm=t");
        for l in [format!("https://drive.google.com/file/d/{id}/view?usp=sharing"), format!("https://drive.google.com/open?id={id}"), format!(" https://drive.google.com/uc?export=download&id={id} ")] { assert_eq!(looks_url(&l).unwrap(), want); }
        assert_eq!(looks_url("https://example.com/a.json?id=aaaaaaaaaaaaaaaaaaaaaaaa").unwrap(), "https://example.com/a.json?id=aaaaaaaaaaaaaaaaaaaaaaaa");
        assert!(looks_url("hello").is_err() && looks_url("file:///c/x").is_err() && looks_url("https://").is_err());
        assert_eq!(drive_link(&format!("see https://drive.google.com/file/d/{id}/view ok")), format!("https://drive.google.com/file/d/{id}/view"));
        assert_eq!(drive_link("https://example.com/secret"), "");
    }
}
