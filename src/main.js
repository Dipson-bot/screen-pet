// Screen-pet: a pet that sits on your desktop and wears the looks you add.
const { app, BrowserWindow, ipcMain, Menu, Tray, screen, dialog, nativeImage, Notification, clipboard } = require("electron");
const fs = require("fs");
const path = require("path");

if (process.platform === "linux") app.commandLine.appendSwitch("enable-transparent-visuals"); // see-through windows on Linux
// software drawing: the pet is one small picture, and this saves ~70 MB (no graphics-card process) at the same CPU
if (process.platform !== "linux") app.disableHardwareAcceleration(); // not on Linux: there it can turn the see-through window black
if (process.env.SCREEN_PET_DATA) app.setPath("userData", process.env.SCREEN_PET_DATA); // tests: a throwaway data folder
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

const DATA = () => path.join(app.getPath("userData"), "screen-pet.json");
const SIZES = { small: 90, normal: 130, large: 190, xl: 260 };
const DEF = { list: [], pick: 0, lists: [], listOn: -1, turns: 0, moveMs: 4000, moveEvery: 0, size: "normal", still: false, guided: false, link: "", timer: null, reminders: [], pos: null, hidden: false };
const TOP = 64, BOTTOM = 26; // room above the pet for its speech bubble, below for the timer
let state = load(), petWin = null, lookWin = null, tray = null, saveT = 0;

function load() {
  try { return Object.assign({}, DEF, JSON.parse(fs.readFileSync(DATA(), "utf8"))); } catch (e) { return Object.assign({}, DEF); }
}
function save() { // written a moment later, so a burst of changes is one write; a temp file then a rename, so a crash never leaves half a file
  clearTimeout(saveT);
  saveT = setTimeout(() => { try { const f = DATA(); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + ".tmp", JSON.stringify(state)); fs.renameSync(f + ".tmp", f); } catch (e) { console.error("save failed", e); } }, 300);
}
const pub = () => ({ list: state.list, pick: state.pick, lists: state.lists, listOn: state.listOn, turns: state.turns, moveMs: state.moveMs, moveEvery: state.moveEvery, size: state.size, still: !!state.still, guided: !!state.guided, link: state.link || "", timer: state.timer, reminders: state.reminders || [] });
// the pet window gets a short note per look (marked? which picture?) and asks for the one look it wears, so it never holds all the pictures
const petPub = () => Object.assign(pub(), { list: state.list.map((x) => ({ day: !!x.day, k: String(x.src).length + "|" + (x.stay || 0) + "|" + (x.name || "") })) });
const isPet = (e) => petWin && !petWin.isDestroyed() && e.sender === petWin.webContents;
function tell() { if (petWin && !petWin.isDestroyed()) petWin.webContents.send("state", petPub()); if (lookWin && !lookWin.isDestroyed()) lookWin.webContents.send("state", pub()); updateMenu(); }

// ---- the pet window ----
function petBounds() {
  const px = SIZES[state.size] || SIZES.normal, w = Math.max(px + 60, 210), h = px + 30 + TOP + BOTTOM;
  let p = state.pos;
  const ok = p && screen.getAllDisplays().some((d) => { const a = d.workArea; return p.x >= a.x - w / 2 && p.y >= a.y - h / 2 && p.x < a.x + a.width - w / 2 && p.y < a.y + a.height - h / 2; });
  if (!ok) { const a = screen.getPrimaryDisplay().workArea; p = { x: a.x + a.width - w - 24, y: a.y + a.height - h - 8 }; }
  return { x: Math.round(p.x), y: Math.round(p.y), width: w, height: h };
}
function showPet() {
  if (petWin && !petWin.isDestroyed()) { petWin.setBounds(petBounds()); petWin.showInactive(); return; }
  petWin = new BrowserWindow(Object.assign(petBounds(), {
    frame: false, transparent: true, resizable: false, alwaysOnTop: true, skipTaskbar: true, hasShadow: false, focusable: true, show: false,
    backgroundColor: "#00000000", webPreferences: { preload: path.join(__dirname, "pet-preload.js"), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  }));
  petWin.setAlwaysOnTop(true, "floating");
  if (process.platform === "darwin") petWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  if (process.platform !== "linux") petWin.setIgnoreMouseEvents(true, { forward: true });
  petWin.loadFile(path.join(__dirname, "pet.html"));
  petWin.once("ready-to-show", () => petWin.showInactive());
  petWin.on("closed", () => { petWin = null; });
}
function setHidden(h) { state.hidden = h; save(); if (h) { if (petWin && !petWin.isDestroyed()) petWin.close(); } else showPet(); updateMenu(); }

// ---- the Looks window ----
function openLooks(tab) {
  if (tab === "remind" || tab === "looks") openTab = tab; else openTab = "looks";
  if (lookWin && !lookWin.isDestroyed()) { lookWin.webContents.send("tab", openTab); lookWin.show(); lookWin.focus(); return; }
  lookWin = new BrowserWindow({ width: 900, height: 720, minWidth: 640, minHeight: 480, title: "Screen-pet looks", autoHideMenuBar: true, icon: iconPath(),
    webPreferences: { preload: path.join(__dirname, "looks-preload.js"), contextIsolation: true, nodeIntegration: false } });
  lookWin.loadFile(path.join(__dirname, "looks.html"));
  lookWin.on("closed", () => { lookWin = null; });
}

// ---- menus ----
// the same choices as Ranky in Personal ClickUp Manager, so an imported looks file shows its own settings; turns -1 = after each Move, then 1 sec
const EVERY = [[0,"Off"],[-1,"After each Move, then 1 sec"],[0.5,"Every 30 seconds"],[1,"Every minute"],[2,"Every 2 minutes"],[3,"Every 3 minutes"],[5,"Every 5 minutes"],[10,"Every 10 minutes"],[15,"Every 15 minutes"],[30,"Every 30 minutes"],[60,"Every hour"]];
const MOVES = [[0,"Only on a switch or double-click"],[-1,"All the time (each Move, then 1 sec)"],[0.5,"Every 30 seconds"],[1,"Every minute"],[2,"Every 2 minutes"],[3,"Every 3 minutes"],[5,"Every 5 minutes"],[10,"Every 10 minutes"],[15,"Every 15 minutes"],[30,"Every 30 minutes"],[60,"Every hour"]];
const SPEED = [[900, "Fast"], [1500, "Normal"], [2500, "Slow"], [4000, "Very slow"]];
function menuTemplate() {
  const marked = state.list.length; // with none marked, all looks take turns
  return [
    { label: "Looks", submenu: state.list.length ? state.list.slice(0, 60).map((x, i) => ({ label: (x.name || "Look " + (i + 1)).slice(0, 40), type: "radio", checked: i === state.pick, click: () => { state.pick = i; save(); tell(); } })) : [{ label: "No looks yet", enabled: false }] },
    { label: "Switch looks", submenu: EVERY.map(([v, l]) => ({ label: l, type: "radio", checked: (state.turns || 0) === v, enabled: !v || marked > 1, click: () => { state.turns = v; save(); tell(); } })).concat(marked > 1 ? [] : [{ type: "separator" }, { label: "Add 2 or more looks first", enabled: false }]) },
    { label: "Play moves", submenu: MOVES.map(([v, l]) => ({ label: l, type: "radio", checked: (state.moveEvery || 0) === v, click: () => { state.moveEvery = v; save(); tell(); } })) },
    { label: "Move speed", submenu: SPEED.map(([v, l]) => ({ label: l, type: "radio", checked: state.moveMs === v, click: () => { state.moveMs = v; save(); tell(); } })) },
    { label: "Pose", submenu: [[false, "Changing (plays its moves)"], [true, "Static (one pose, nothing moves)"]].map(([v, l]) => ({ label: l, type: "radio", checked: !!state.still === v, click: () => { state.still = v; save(); tell(); } })) },
    { label: state.timer ? "Timer (running)" : "Timer", submenu: [5, 10, 15, 25, 30, 45, 60].map((m) => ({ label: m + " minutes", click: () => startTimer(m) })).concat(state.timer ? [{ type: "separator" }, { label: "Stop the timer", click: () => stopTimer() }] : []) },
    { label: "Reminders…", click: () => openLooks("remind") },
    { label: "Size", submenu: [["small", "Small"], ["normal", "Normal"], ["large", "Large"], ["xl", "Extra large"]].map(([v, l]) => ({ label: l, type: "radio", checked: state.size === v, click: () => { state.size = v; save(); if (petWin && !petWin.isDestroyed()) petWin.setBounds(petBounds()); tell(); } })) },
    { type: "separator" },
    { label: "Manage looks…", click: openLooks },
    process.platform === "linux" ? null : { label: "Start with my computer", type: "checkbox", checked: app.getLoginItemSettings().openAtLogin, click: (m) => app.setLoginItemSettings({ openAtLogin: m.checked }) },
    { label: state.hidden ? "Show the pet" : "Hide the pet", click: () => setHidden(!state.hidden) },
    { type: "separator" },
    { label: "Quit Screen-pet", click: () => app.quit() },
  ].filter(Boolean);
}
function iconPath() { return path.join(__dirname, "icon.png"); }
function updateMenu() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate(menuTemplate()));
}
function makeTray() {
  let img = nativeImage.createFromPath(iconPath());
  if (!img.isEmpty()) img = img.resize({ width: process.platform === "darwin" ? 18 : 20, height: process.platform === "darwin" ? 18 : 20 });
  try { tray = new Tray(img); } catch (e) { tray = null; return; } // some Linux desktops have no tray: the pet's right-click menu still has everything
  tray.setToolTip("Screen-pet");
  tray.on("click", () => { if (process.platform === "darwin") return; if (state.hidden) setHidden(false); openLooks(); }); // a click opens the app; only the menu hides the pet
  updateMenu();
}

// ---- messages from the windows ----
let drag = null, openTab = "looks";
ipcMain.handle("tab", () => openTab);
ipcMain.on("mouse", (e, over) => { if (petWin && !petWin.isDestroyed() && process.platform !== "linux") petWin.setIgnoreMouseEvents(!over, { forward: true }); });

// ---- timer and reminders: a single check every 15 s, the timer's own end on a timeout ----
let timerT = 0;
function alert(text) {
  if (petWin && !petWin.isDestroyed()) petWin.webContents.send("say", { text, move: true });
  try { if (Notification.isSupported()) new Notification({ title: "Screen-pet", body: text, icon: iconPath(), silent: false }).show(); } catch (e) {}
}
function armTimer() {
  clearTimeout(timerT); const t = state.timer; if (!t) return;
  const left = t.end - Date.now();
  if (left <= 0) { state.timer = null; save(); tell(); alert(t.label || "Time is up!"); return; }
  timerT = setTimeout(armTimer, Math.min(left, 2147483000));
}
function startTimer(min, label) { state.timer = { end: Date.now() + min * 60000, min, label: String(label || min + " minutes are up!").slice(0, 120) }; save(); tell(); armTimer(); }
function stopTimer() { state.timer = null; clearTimeout(timerT); save(); tell(); }
const dayKey = (d) => d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();
function checkReminders() {
  const now = new Date(), today = dayKey(now), mins = now.getHours() * 60 + now.getMinutes(); let changed = false;
  for (const r of state.reminders || []) {
    if (r.off) continue;
    if (r.repeat === "once") { if (r.at && Date.now() >= r.at) { alert(r.text); r.off = true; changed = true; } continue; }
    const weekday = now.getDay() >= 1 && now.getDay() <= 5;
    if (r.repeat === "weekdays" && !weekday) continue;
    if (mins >= r.h * 60 + r.m && r.last !== today && mins - (r.h * 60 + r.m) < 60) { r.last = today; alert(r.text); changed = true; } // a missed one (computer asleep) still comes within the hour
  }
  if (changed) { state.reminders = state.reminders.filter((r) => !(r.off && r.repeat === "once" && Date.now() - r.at > 86400000)); save(); tell(); }
}
ipcMain.handle("timer", (e, min, label) => { if (Number(min) > 0) startTimer(Math.min(1440, Number(min)), label); else stopTimer(); return pub(); });
ipcMain.handle("reminders", (e, list) => { // from the window: text, time and repeat only
  state.reminders = (Array.isArray(list) ? list : []).slice(0, 50).map((r) => ({ id: String(r.id || Date.now() + Math.random()).slice(0, 40), text: String(r.text || "Reminder").slice(0, 200), h: Math.max(0, Math.min(23, Number(r.h) || 0)), m: Math.max(0, Math.min(59, Number(r.m) || 0)),
    repeat: ["once", "daily", "weekdays"].includes(r.repeat) ? r.repeat : "once", at: Number(r.at) || 0, last: r.last || "", off: !!r.off }));
  save(); tell(); return pub();
});

// ---- Get looks from a link: a Google Drive share link or any direct link to a looks file ----
ipcMain.handle("fetch-looks", async (e, link) => {
  const raw = String(link || "").trim(); let u;
  try { u = new URL(raw); } catch (err) { return { error: "That isn’t a link." }; }
  if (!/^https?:$/.test(u.protocol)) return { error: "Use an https link." };
  const id = (raw.match(/\/file\/d\/([\w-]{20,})/) || raw.match(/[?&]id=([\w-]{20,})/) || [])[1];
  const url = /(^|\.)google\.com$/.test(u.hostname) && id ? "https://drive.usercontent.google.com/download?id=" + id + "&export=download&confirm=t" : raw;
  try {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 180000);
    const r = await fetch(url, { redirect: "follow", signal: ctl.signal }); clearTimeout(t);
    if (!r.ok) return { error: "The link answered " + r.status + (r.status === 404 || r.status === 403 ? ": check that it is shared with anyone who has the link." : ".") };
    const len = Number(r.headers.get("content-length")) || 0; if (len > 300 * 1048576) return { error: "That file is over 300 MB." };
    const text = await r.text();
    if (/^\s*</.test(text)) return { error: "The link gave a web page, not a looks file: share it with anyone who has the link." };
    state.link = raw.slice(0, 500); save();
    return { text };
  } catch (err) { return { error: err && err.name === "AbortError" ? "The download took too long." : "Couldn’t download it: " + String((err && err.message) || err).slice(0, 120) }; }
});
ipcMain.handle("get", (e) => (isPet(e) ? petPub() : pub()));
ipcMain.handle("look", (e, i) => state.list[Number(i)] || null);
// a copied Google Drive link fills the link box (only a Drive file link, nothing else from the clipboard)
ipcMain.handle("clip-link", () => { const t = String(clipboard.readText() || "").trim(); const m = t.match(/https:\/\/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?[^\s]*id=)[\w-]{20,}[^\s]*/); return m ? m[0].slice(0, 500) : ""; });
ipcMain.on("menu", () => { if (petWin && !petWin.isDestroyed()) Menu.buildFromTemplate(menuTemplate()).popup({ window: petWin }); });
ipcMain.on("drag", (e, kind, x, y) => {
  if (!petWin || petWin.isDestroyed()) return;
  if (kind === "start") { const b = petWin.getBounds(); drag = { dx: x - b.x, dy: y - b.y }; return; }
  if (!drag) return;
  const b = petWin.getBounds(), nx = Math.round(x - drag.dx), ny = Math.round(y - drag.dy);
  petWin.setBounds({ x: nx, y: ny, width: b.width, height: b.height });
  if (kind === "end") { drag = null; state.pos = { x: nx, y: ny }; save(); }
});
ipcMain.handle("set", (e, patch) => { // from the Looks window: only these keys
  for (const k of ["list", "pick", "lists", "listOn", "turns", "moveMs", "moveEvery", "size", "still", "guided"]) if (patch && k in patch) state[k] = patch[k];
  if (!Array.isArray(state.list)) state.list = [];
  state.pick = Math.max(0, Math.min(Number(state.pick) || 0, state.list.length - 1));
  save(); tell(); if (petWin && !petWin.isDestroyed()) petWin.setBounds(petBounds());
  return pub();
});
ipcMain.handle("open-file", async (e, kind) => {
  const filters = kind === "json" ? [{ name: "Looks file", extensions: ["json"] }] : [{ name: "Pictures", extensions: ["png", "webp", "gif", "jpg", "jpeg", "svg"] }];
  const pre = process.env.SCREEN_PET_DATA && process.env.SCREEN_PET_PICK; // tests: the file to open, instead of the dialog
  const r = pre ? { canceled: false, filePaths: fs.readFileSync(pre, "utf8").split(/\r?\n/).filter(Boolean) } : await dialog.showOpenDialog(lookWin || undefined, { properties: kind === "json" ? ["openFile"] : ["openFile", "multiSelections"], filters });
  if (r.canceled) return [];
  return r.filePaths.slice(0, 40).map((f) => {
    const st = fs.statSync(f); if (st.size > 60 * 1048576) return { name: path.basename(f), error: "over 60 MB" };
    const buf = fs.readFileSync(f), ext = path.extname(f).slice(1).toLowerCase();
    if (kind === "json") return { name: path.basename(f), text: buf.toString("utf8") };
    const type = { jpg: "jpeg", svg: "svg+xml" }[ext] || ext;
    return { name: path.basename(f), src: "data:image/" + type + ";base64," + buf.toString("base64") };
  });
});

app.whenReady().then(() => {
  if (process.platform === "darwin" && app.dock) app.dock.hide(); // a pet, not a window app: it lives in the menu bar
  makeTray();
  if (state.hidden) { state.hidden = false; save(); } // starting the app always brings the pet back
  showPet();
  armTimer(); checkReminders(); setInterval(checkReminders, 15000);
  if (!state.list.length) openLooks(); // first run: show where looks are added
  screen.on("display-removed", () => { if (petWin && !petWin.isDestroyed()) petWin.setBounds(petBounds()); });
});
app.on("second-instance", () => { if (state.hidden) setHidden(false); openLooks(); });
app.on("window-all-closed", (e) => { /* keep running in the tray */ });
app.on("before-quit", () => { clearTimeout(saveT); try { fs.writeFileSync(DATA(), JSON.stringify(state)); } catch (e) {} });
