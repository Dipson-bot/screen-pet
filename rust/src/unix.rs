//! What the Mac and Linux do the same way: one at a time, notes, local time, start with the computer.
use super::{boxed, post, screens};
use crate::{data::Local, page, pet::{self, Ev, Rect}, testing};
use std::{fs, io::{BufRead, BufReader, Write}, os::unix::net::{UnixListener, UnixStream}, path::PathBuf, process::{Command, Stdio}};

const MAC: bool = cfg!(target_os = "macos");
fn home() -> PathBuf { std::env::var("HOME").unwrap_or_default().into() }
pub fn config() -> PathBuf { if MAC { home().join("Library/Application Support") } else { std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from).filter(|p| p.is_absolute()).unwrap_or_else(|| home().join(".config")) } }
static SINCE: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();
pub fn ready() { let _ = SINCE.set(std::time::Instant::now()); }
/// At once: every change is already saved, and windows taken apart on the way out would still tell the pet things.
pub fn quit() { let _ = fs::remove_file(crate::dir().join("open")); unsafe { libc::_exit(0) } }

/// false = it runs already: that one opens its window.
pub fn alone() -> bool {
    let at = crate::dir().join("open");
    let _ = fs::create_dir_all(crate::dir());
    if let Ok(mut s) = UnixStream::connect(&at) { let _ = s.write_all(b"open\n"); return false; }
    let _ = fs::remove_file(&at); // of one that was stopped the hard way
    let Ok(l) = UnixListener::bind(&at) else { return true };
    std::thread::spawn(move || for s in l.incoming().flatten() {
        let _ = s.set_read_timeout(Some(std::time::Duration::from_secs(2))); // one that says nothing never holds up the next
        let mut t = String::new();
        if BufReader::new(s).read_line(&mut t).is_ok() { let t = t.trim_end().to_string(); post(move || told(&t)); }
    });
    true
}
fn told(t: &str) {
    // two starts at sign-in (its own entry and one of version 0.1) aren't someone opening it
    if t == "open" { if SINCE.get().is_none_or(|s| s.elapsed().as_secs() >= 10) { pet::on(Ev::Open); } return; }
    if !testing() { return; }
    // tests: a line of the menu, the pointer, something for the Manage page
    let (what, rest) = t.split_once(' ').unwrap_or((t, ""));
    let n: Vec<i32> = rest.split(' ').filter_map(|x| x.parse().ok()).collect();
    match (what, &n[..]) {
        ("pick", [i]) => pet::picked(*i as usize),
        ("down", [x, y]) => pet::on(Ev::Down(*x, *y)),
        ("move", [x, y]) => pet::on(Ev::Move(*x, *y)),
        ("up", [x, y]) => pet::on(Ev::Up(*x, *y)),
        ("js", _) => page::test(rest),
        ("close", _) => page::close(),
        _ => {}
    }
}
/// Of the screen this place is on, else the nearest one.
pub fn work_at(x: i32, y: i32) -> Rect {
    let far = |r: &Rect| { let (a, b) = ((r.l - x).max(x - r.r).max(0) as i64, (r.t - y).max(y - r.b).max(0) as i64); a * a + b * b };
    screens().into_iter().map(|s| s.work).min_by_key(far).unwrap_or(Rect { l: 0, t: 0, r: 1280, b: 800 })
}
pub fn notify(text: &str) {
    if testing() { return; }
    let mut c = if MAC { let mut c = Command::new("osascript"); c.args(["-e", "on run a", "-e", "display notification (item 1 of a) with title \"Screen-pet\"", "-e", "end run", "--", text]); c }
        else { let mut c = Command::new("notify-send"); c.args(["-a", "Screen-pet", "--", "Screen-pet", &text.replace('&', "&amp;").replace('<', "&lt;")]); c };
    if let Ok(mut p) = c.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn() { std::thread::spawn(move || p.wait()); }
}
pub fn local(ms: i64) -> Local {
    let secs = ms.div_euclid(1000) as libc::time_t;
    let t = unsafe { let mut t: libc::tm = std::mem::zeroed(); libc::localtime_r(&secs, &mut t); t };
    pet::day(t.tm_year + 1900, t.tm_mon as u16 + 1, t.tm_mday as u16, t.tm_hour as u16, t.tm_min as u16, t.tm_wday as u16)
}

// ---------- start with the computer ----------
fn login_file() -> PathBuf { if MAC { home().join("Library/LaunchAgents/com.dipsonbot.screenpet.plist") } else { config().join("autostart/screen-pet.desktop") } }
fn login_text(exe: &str) -> String {
    if MAC {
        let exe = exe.replace('&', "&amp;").replace('<', "&lt;");
        format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n<plist version=\"1.0\"><dict><key>Label</key><string>com.dipsonbot.screenpet</string><key>ProgramArguments</key><array><string>{exe}</string></array><key>RunAtLoad</key><true/></dict></plist>\n")
    } else {
        // the desktop file rules: these four are escaped inside quotes, and % is doubled
        let q: String = exe.chars().flat_map(|c| if "\"`$\\".contains(c) { vec!['\\', c] } else if c == '%' { vec!['%', '%'] } else { vec![c] }).collect();
        format!("[Desktop Entry]\nType=Application\nName=Screen-pet\nExec=\"{q}\"\nX-GNOME-Autostart-enabled=true\n")
    }
}
pub fn at_login() -> bool { login_file().exists() }
pub fn set_at_login(on: bool) {
    if testing() { return; }
    let f = login_file();
    if !on { let _ = fs::remove_file(f); return; }
    let Ok(exe) = std::env::current_exe() else { return };
    if let Some(d) = f.parent() { let _ = fs::create_dir_all(d); }
    if let Err(e) = fs::write(f, login_text(&exe.to_string_lossy())) { boxed(&format!("That couldn't be saved: {e}")); }
}

#[cfg(test)]
mod tests {
    #[test]
    fn starts_with_the_computer_from_any_folder() {
        let t = super::login_text("/a b/x&y$z");
        assert!(if super::MAC { t.contains("<string>/a b/x&amp;y$z</string>") } else { t.contains("Exec=\"/a b/x&y\\$z\"") });
    }
}
