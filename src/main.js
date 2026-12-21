// Screen-pet: a pet that sits on your desktop and wears the looks you add.
const { app, BrowserWindow, ipcMain, Menu, Tray, screen, dialog, nativeImage } = require("electron");
const fs = require("fs");
const path = require("path");

if (process.env.SCREEN_PET_DATA) app.setPath("userData", process.env.SCREEN_PET_DATA); // tests: a throwaway data folder
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

const DATA = () => path.join(app.getPath("userData"), "screen-pet.json");
const SIZES = { small: 90, normal: 130, large: 190, xl: 260 };
const DEF = { list: [], pick: 0, lists: [], listOn: -1, turns: 0, moveMs: 4000, moveEvery: 0, size: "normal", pos: null, hidden: false };
let state = load(), petWin = null, lookWin = null, tray = null, saveT = 0;

function load() {
  try { return Object.assign({}, DEF, JSON.parse(fs.readFileSync(DATA(), "utf8"))); } catch (e) { return Object.assign({}, DEF); }
}
function save() { // written a moment later, so a burst of changes is one write; a temp file then a rename, so a crash never leaves half a file
  clearTimeout(saveT);
  saveT = setTimeout(() => { try { const f = DATA(); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + ".tmp", JSON.stringify(state)); fs.renameSync(f + ".tmp", f); } catch (e) { console.error("save failed", e); } }, 300);
}
const pub = () => ({ list: state.list, pick: state.pick, lists: state.lists, listOn: state.listOn, turns: state.turns, moveMs: state.moveMs, moveEvery: state.moveEvery, size: state.size });
function tell() { for (const w of [petWin, lookWin]) if (w && !w.isDestroyed()) w.webContents.send("state", pub()); updateMenu(); }

// ---- the pet window ----
function petBounds() {
  const px = SIZES[state.size] || SIZES.normal, w = px + 60, h = px + 50;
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
  petWin.loadFile(path.join(__dirname, "pet.html"));
  petWin.once("ready-to-show", () => petWin.showInactive());
  petWin.on("closed", () => { petWin = null; });
}
function setHidden(h) { state.hidden = h; save(); if (h) { if (petWin && !petWin.isDestroyed()) petWin.close(); } else showPet(); updateMenu(); }

// ---- the Looks window ----
function openLooks() {
  if (lookWin && !lookWin.isDestroyed()) { lookWin.show(); lookWin.focus(); return; }
  lookWin = new BrowserWindow({ width: 900, height: 720, minWidth: 640, minHeight: 480, title: "Screen-pet looks", autoHideMenuBar: true, icon: iconPath(),
    webPreferences: { preload: path.join(__dirname, "looks-preload.js"), contextIsolation: true, nodeIntegration: false } });
  lookWin.loadFile(path.join(__dirname, "looks.html"));
  lookWin.on("closed", () => { lookWin = null; });
}

// ---- menus ----
const EVERY = [[0, "Off"], [1, "Every minute"], [5, "Every 5 minutes"], [15, "Every 15 minutes"], [30, "Every 30 minutes"], [60, "Every hour"]];
const SPEED = [[900, "Fast"], [1500, "Normal"], [2500, "Slow"], [4000, "Very slow"]];
function menuTemplate() {
  const marked = state.list.length; // with none marked, all looks take turns
  return [
    { label: "Looks", submenu: state.list.length ? state.list.slice(0, 60).map((x, i) => ({ label: (x.name || "Look " + (i + 1)).slice(0, 40), type: "radio", checked: i === state.pick, click: () => { state.pick = i; save(); tell(); } })) : [{ label: "No looks yet", enabled: false }] },
    { label: "Switch looks", submenu: EVERY.map(([v, l]) => ({ label: l, type: "radio", checked: (state.turns || 0) === v, enabled: !v || marked > 1, click: () => { state.turns = v; save(); tell(); } })).concat(marked > 1 ? [] : [{ type: "separator" }, { label: "Add 2 or more looks first", enabled: false }]) },
    { label: "Play moves", submenu: [[0, "Only on a switch or double-click"], [-1, "All the time"], [1, "Every minute"], [5, "Every 5 minutes"], [15, "Every 15 minutes"]].map(([v, l]) => ({ label: l, type: "radio", checked: (state.moveEvery || 0) === v, click: () => { state.moveEvery = v; save(); tell(); } })) },
    { label: "Move speed", submenu: SPEED.map(([v, l]) => ({ label: l, type: "radio", checked: state.moveMs === v, click: () => { state.moveMs = v; save(); tell(); } })) },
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
  tray.on("click", () => { if (process.platform !== "darwin") setHidden(!state.hidden); });
  updateMenu();
}

// ---- messages from the windows ----
let drag = null;
ipcMain.handle("get", () => pub());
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
  for (const k of ["list", "pick", "lists", "listOn", "turns", "moveMs", "moveEvery", "size"]) if (patch && k in patch) state[k] = patch[k];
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
  if (!state.hidden) showPet();
  if (!state.list.length) openLooks(); // first run: show where looks are added
  screen.on("display-removed", () => { if (petWin && !petWin.isDestroyed()) petWin.setBounds(petBounds()); });
});
app.on("second-instance", () => { if (state.hidden) setHidden(false); openLooks(); });
app.on("window-all-closed", (e) => { /* keep running in the tray */ });
app.on("before-quit", () => { clearTimeout(saveT); try { fs.writeFileSync(DATA(), JSON.stringify(state)); } catch (e) {} });
