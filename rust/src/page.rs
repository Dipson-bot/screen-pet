//! Manage looks: the page in ../src/looks.html, in the system's own web view. It is there only while its window is open.
use crate::{data, pet, sys::{self, Frame}};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::{borrow::Cow, cell::{Cell, RefCell}, collections::HashMap, path::Path, sync::Mutex, time::Duration};
use wry::{http::{Request, Response}, WebContext, WebView, WebViewBuilder};

/// Closed in this order: first what is in the window.
struct Open { view: WebView, _ctx: Box<WebContext>, frame: Frame }
thread_local! {
    static OPEN: RefCell<Option<Open>> = const { RefCell::new(None) };
    /// the web view is being made, which goes on handling clicks meanwhile
    static BUSY: Cell<bool> = const { Cell::new(false) };
    static TAB: Cell<&'static str> = const { Cell::new("looks") };
}
/// Answers can be 20 MB: the page fetches them, once.
static ANSWERS: Mutex<Option<HashMap<String, Vec<u8>>>> = Mutex::new(None);

const SHIM: &str = r#"(() => {
  if (window.pet) return;
  const wait = {}, tabs = [], states = []; let n = 0;
  const ask = (op, ...a) => new Promise((done, fail) => { const id = ++n; wait[id] = [done, fail]; window.ipc.postMessage(JSON.stringify({ id, op, a })); });
  window.pet = { get: () => ask("get"), set: (p) => ask("set", p), openFile: (k) => ask("openFile", k), fetchLooks: (l) => ask("fetchLooks", l), clipLink: () => ask("clipLink"),
    timer: (m, l) => ask("timer", m, l), reminders: (l) => ask("reminders", l), tab: () => ask("tab"), onTab: (f) => tabs.push(f), onState: (f) => states.push(f) };
  window.petHost = {
    done: async (id) => { const w = wait[id]; delete wait[id]; if (!w) return; try { const r = await fetch("/answer/" + id); w[0](await r.json()); } catch (e) { w[1](e); } },
    tab: (t) => tabs.forEach((f) => f(t)), state: async () => { const s = await window.pet.get(); states.forEach((f) => f(s)); } };
})();"#;

fn file(path: &str) -> Option<(&'static str, Cow<'static, [u8]>)> {
    Some(match path {
        "/looks.html" => ("text/html; charset=utf-8", include_bytes!("../../src/looks.html").into()),
        "/looks.js" => ("text/javascript; charset=utf-8", include_bytes!("../../src/looks.js").into()),
        "/sheet.js" => ("text/javascript; charset=utf-8", include_bytes!("../../src/sheet.js").into()),
        "/ranky-art.js" => ("text/javascript; charset=utf-8", include_bytes!("../../src/ranky-art.js").into()),
        "/icon.png" => ("image/png", include_bytes!("../../src/icon.png").into()),
        p => ("application/json", ANSWERS.lock().unwrap().as_mut()?.remove(p.strip_prefix("/answer/")?)?.into()),
    })
}
pub fn open(tab: &'static str) {
    TAB.set(tab);
    let there = OPEN.with_borrow(|o| o.as_ref().map(|o| { let _ = o.view.evaluate_script(&format!("window.petHost&&petHost.tab({:?})", tab)); o.frame.front(); }));
    if there.is_some() || BUSY.replace(true) { return; }
    let frame = Frame::new("Screen-pet looks", 900, 720, || sys::post(close));
    let mut ctx = Box::new(WebContext::new(Some(crate::dir().join("web"))));
    let b = WebViewBuilder::new_with_web_context(&mut ctx)
        .with_custom_protocol("pet".into(), |_, r: Request<Vec<u8>>| match file(r.uri().path()) {
            Some((kind, b)) => Response::builder().header("Content-Type", kind).header("Cache-Control", "no-store").body(b).unwrap(),
            None => Response::builder().status(404).body(Vec::new().into()).unwrap(),
        })
        .with_initialization_script(SHIM)
        // a file window can't open in the middle of a message from the page: a moment later
        .with_ipc_handler(|r: Request<String>| { let m = r.into_body(); sys::post(move || asked(m)); })
        // only its own page, never a site
        .with_navigation_handler(|u| ["pet://localhost/", "http://pet.localhost/", "https://pet.localhost/"].iter().any(|s| u.starts_with(s)) || u == "about:blank")
        .with_url("pet://localhost/looks.html");
    let made = frame.fill(b);
    BUSY.set(false);
    match made {
        Ok(view) => { frame.front(); OPEN.set(Some(Open { view, _ctx: ctx, frame })); }
        Err(e) => { drop(frame); sys::boxed(&format!("The window couldn't be opened: {e}\n\n{}", sys::NO_VIEW)); }
    }
}
pub fn close() { if let Some(o) = OPEN.take() { drop(o.view); drop(o.frame); } *ANSWERS.lock().unwrap() = None; }
/// Something was changed outside this window.
pub fn changed() { OPEN.with_borrow(|o| if let Some(o) = o { let _ = o.view.evaluate_script("window.petHost&&petHost.state()"); }); }

/// Tests: runs this in the page; what it gives is in page.json.
#[cfg(unix)]
pub fn test(js: &str) {
    let to = std::env::var_os("SCREEN_PET_SHOTS").map(|d| std::path::PathBuf::from(d).join("page.json"));
    let Some(to) = to else { return };
    OPEN.with_borrow(|o| match o { Some(o) => { let _ = o.view.evaluate_script_with_callback(js, move |r| { let _ = std::fs::write(&to, r); }); } None => { let _ = std::fs::write(&to, "\"closed\""); } });
}

fn answer(id: u64, b: Vec<u8>) {
    OPEN.with_borrow(|o| if let Some(o) = o {
        ANSWERS.lock().unwrap().get_or_insert_default().insert(id.to_string(), b);
        let _ = o.view.evaluate_script(&format!("petHost.done({id})"));
    });
}
fn asked(m: String) {
    let Some(v) = data::parse(m.as_bytes()) else { return };
    drop(m);
    let id = v["id"].as_u64().unwrap_or(0);
    let (a, b) = (&v["a"][0], &v["a"][1]);
    // the page's wait ends with an error when there is no answer
    let all = || pet::page_data().unwrap_or_else(|e| { sys::boxed(&e); Vec::new() });
    let v = match v["op"].as_str().unwrap_or("") {
        "get" => all(),
        "set" => { if let Err(e) = pet::patch(a) { sys::boxed(&format!("The looks couldn't be saved: {e}")); } all() }
        "timer" => { pet::timer(a.as_f64().or_else(|| a.as_str()?.parse().ok()).unwrap_or(0.0), b.as_str().unwrap_or("")); all() }
        "reminders" => { pet::set_reminders(a); all() }
        "tab" => json!(TAB.get()).to_string().into(),
        "clipLink" => json!(data::drive_link(&sys::clip_text())).to_string().into(),
        "openFile" => {
            let looks = a == "json";
            let files = std::env::var_os("SCREEN_PET_PICK").filter(|_| crate::testing()).and_then(|f| std::fs::read_to_string(f).ok()).map(|t| t.lines().filter(|l| !l.is_empty()).map(Into::into).collect()).unwrap_or_else(|| OPEN.with_borrow(|o| o.as_ref().map(|o| o.frame.raw())).map_or(Vec::new(), |w| sys::pick_files(w, looks)));
            let all: Vec<Value> = files.iter().take(40).map(|f| read(f, looks)).collect();
            Value::Array(all).to_string().into()
        }
        "fetchLooks" => {
            let link = a.as_str().unwrap_or("").trim().to_string();
            std::thread::spawn(move || {
                let r = fetch(&link);
                sys::post(move || { if r.is_ok() { pet::set_link(&link.chars().take(500).collect::<String>()); } answer(id, match r { Ok(t) => json!({ "text": t }), Err(e) => json!({ "error": e }) }.to_string().into()); });
            });
            return;
        }
        _ => b"null".to_vec(),
    };
    answer(id, v);
}
fn read(f: &Path, looks: bool) -> Value {
    let name = f.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    if std::fs::metadata(f).map_or(0, |m| m.len()) > 60 * 1048576 { return json!({ "name": name, "error": "over 60 MB" }); }
    let Ok(b) = std::fs::read(f) else { return json!({ "name": name, "error": "can't be read" }) };
    if looks { return json!({ "name": name, "text": String::from_utf8_lossy(&b) }); }
    let ext = f.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    let kind = match ext.as_str() { "jpg" => "jpeg", "svg" => "svg+xml", e => e };
    json!({ "name": name, "src": format!("data:image/{kind};base64,{}", STANDARD.encode(b)) })
}
/// The looks file behind a link.
pub fn fetch(link: &str) -> Result<String, String> {
    let url = data::looks_url(link)?;
    let tls = ureq::tls::TlsConfig::builder().provider(ureq::tls::TlsProvider::NativeTls).root_certs(ureq::tls::RootCerts::PlatformVerifier).build();
    let agent: ureq::Agent = ureq::Agent::config_builder().tls_config(tls).http_status_as_error(false).timeout_global(Some(Duration::from_secs(180))).build().into();
    let bad = |e: ureq::Error| match e { ureq::Error::Timeout(_) => "The download took too long.".to_string(), ureq::Error::BodyExceedsLimit(_) => "That file is over 300 MB.".into(), e => format!("Couldn’t download it: {}", e.to_string().chars().take(120).collect::<String>()) };
    let mut r = agent.get(&url).call().map_err(bad)?;
    let s = r.status().as_u16();
    if !(200..300).contains(&s) { return Err(format!("The link answered {s}{}", if s == 404 || s == 403 { ": check that it is shared with anyone who has the link." } else { "." })); }
    let b = r.body_mut().with_config().limit(300 * 1048576).read_to_vec().map_err(bad)?;
    let t = String::from_utf8_lossy(&b).into_owned();
    if t.trim_start_matches('\u{feff}').trim_start().starts_with('<') { return Err("The link gave a web page, not a looks file: share it with anyone who has the link.".into()); }
    Ok(t)
}
