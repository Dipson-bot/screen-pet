// Uses the real program like a person would: node test/app.js <screen-pet> <folder for pictures>
// It has a data folder of its own; nothing of this computer's Screen-pet is touched. On Windows it stays off the screen.
// Linux needs a screen (xvfb-run), xdotool and ImageMagick.
const { spawn, execFileSync } = require("child_process"), fs = require("fs"), os = require("os"), path = require("path"), assert = require("assert"), http = require("http"), net = require("net"), zlib = require("zlib");
const [exe, shots] = [path.resolve(process.argv[2]), path.resolve(process.argv[3] || "shots")];
const data = fs.mkdtempSync(path.join(os.tmpdir(), "screen-pet-try-")), wait = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(shots, { recursive: true });
const win = process.platform === "win32", mac = process.platform === "darwin";
const PORT = 9400 + (process.pid % 500);

// a picture of one colour, as PNG
function png(r, g, b, n = 64) {
  const crc = (d) => { let c = ~0; for (const x of d) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
  const part = (t, d) => { const h = Buffer.alloc(4), c = Buffer.alloc(4), b2 = Buffer.concat([Buffer.from(t), d]); h.writeUInt32BE(d.length); c.writeUInt32BE(crc(b2)); return Buffer.concat([h, b2, c]); };
  const i = Buffer.alloc(13); i.writeUInt32BE(n, 0); i.writeUInt32BE(n, 4); i[8] = 8; i[9] = 6;
  const row = Buffer.concat([Buffer.from([0]), ...Array(n).fill(Buffer.from([r, g, b, 255]))]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part("IHDR", i), part("IDAT", zlib.deflateSync(Buffer.concat(Array(n).fill(row)))), part("IEND", Buffer.alloc(0))]);
}
const url = (...c) => "data:image/png;base64," + png(...c).toString("base64");

let app;
const [DOWN, UP, MOVE, PICK, CLOSE] = [0x201, 0x202, 0x200, 0x8004, 0x10];
// Windows: mouse and menu messages to its window
let ps, out = "", n = 0;
if (win) {
  ps = spawn("powershell", ["-NoProfile", "-Command", "-"], { stdio: ["pipe", "pipe", "inherit"] });
  ps.stdout.on("data", (d) => (out += d));
  ps.stdin.write(`Add-Type -Name W -Namespace T -MemberDefinition '[DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern System.IntPtr FindWindowEx(System.IntPtr p,System.IntPtr a,string c,string t); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr h,out uint id); [DllImport("user32.dll")] public static extern bool PostMessage(System.IntPtr h,uint m,System.IntPtr w,System.IntPtr l); public static System.IntPtr Of(uint pid,string t){System.IntPtr h=System.IntPtr.Zero;uint id;while((h=FindWindowEx(System.IntPtr.Zero,h,null,t))!=System.IntPtr.Zero){GetWindowThreadProcessId(h,out id);if(id==pid)return h;}return h;}'\n`);
}
const shell = async (c) => { const k = "#" + ++n + "#"; ps.stdin.write(c + "; Write-Output '" + k + "'\n"); for (let i = 0; i < 400; i++) { if (out.includes(k)) { const r = out.slice(0, out.indexOf(k)).trim(); out = out.slice(out.indexOf(k) + k.length); return r; } await wait(25); } throw new Error("PowerShell didn't answer"); };
// the Mac and Linux: the program's own test line; on Linux the real pointer
const line = (s) => new Promise((r) => { const c = net.connect(path.join(data, "open"), () => c.end(s + "\n")); c.on("close", r); c.on("error", r); });
const tool = (c, ...a) => { try { return execFileSync(c, a.map(String), { timeout: 15000 }).toString(); } catch (e) { console.log("  " + c + ": " + String(e.stderr || e.message).slice(0, 300)); return ""; } };
const photo = (name) => mac ? tool("screencapture", "-x", path.join(shots, name + ".png")) : win ? "" : tool("import", "-window", "root", path.join(shots, name + ".png"));
const send = async (m, w, x = 0, y = 0, t = "Screen-pet") => {
  if (win) return shell(`$h=[T.W]::Of(${app.pid},'${t}'); [void][T.W]::PostMessage($h,${m},[IntPtr]${w},[IntPtr]${((y & 0xffff) << 16) | (x & 0xffff)})`);
  if (m === PICK) return line("pick " + w);
  if (m === CLOSE) return line("close");
  if (mac) return line({ [DOWN]: "down", [UP]: "up", [MOVE]: "move" }[m] + " " + x + " " + y);
  tool("xdotool", "mousemove", x, y); if (m !== MOVE) tool("xdotool", m === DOWN ? "mousedown" : "mouseup", 1);
};
const pick = (id) => send(PICK, id);
const pet = () => { for (let i = 0; i < 20; i++) try { return JSON.parse(fs.readFileSync(path.join(shots, "pet.json"), "utf8")); } catch (e) {} };
const until = async (what, f, ms = 8000) => { const t = Date.now(); for (;;) { let r; try { r = await f(); } catch (e) {} if (r) return r; if (Date.now() - t > ms) throw new Error("not in time: " + what + " " + JSON.stringify(pet())); await wait(30); } };
const kept = () => JSON.parse(fs.readFileSync(path.join(data, "pet.json"), "utf8"));
const start = (args = []) => { const c = spawn(exe, args, { env: Object.assign({}, process.env, { SCREEN_PET_DATA: data, SCREEN_PET_SHOTS: shots, SCREEN_PET_PICK: path.join(data, "pick.txt"), WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=" + PORT }), stdio: "inherit" }); c.gone = new Promise((r) => c.on("exit", r)); return c; };

// the Manage page
let ws, id = 0; const asks = {};
const json = () => new Promise((r) => http.get({ port: PORT, path: "/json" }, (s) => { let b = ""; s.on("data", (d) => (b += d)); s.on("end", () => r(JSON.parse(b))); }).on("error", () => r([])));
const cdp = (method, params = {}) => new Promise((r, no) => { asks[++id] = r; setTimeout(() => no(new Error("the page doesn't answer: " + JSON.stringify(params).slice(0, 120))), 15000).unref(); ws.send(JSON.stringify({ id, method, params })); });
const answer = path.join(shots, "page.json");
const ask = async (e) => { fs.rmSync(answer, { force: true }); await line("js " + e); for (let i = 0; i < 100; i++) { try { return JSON.parse(fs.readFileSync(answer, "utf8")); } catch (x) {} await wait(30); } return undefined; };
async function page() {
  if (!win) return until("the Manage window", async () => (await ask("typeof pet+document.readyState")) === "objectcomplete", 60000);
  const t = await until("the Manage window", async () => (await json()).find((x) => /looks\.html/.test(x.url)), 60000);
  ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  ws.onmessage = (m) => { m = JSON.parse(m.data); if (asks[m.id]) asks[m.id](m); };
  await cdp("Runtime.enable");
}
const closed = () => until("the closed window", async () => win ? (await json()).length === 0 : (await ask("1")) === "closed");
const js = async (e) => {
  if (win) { const r = (await cdp("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true })).result; if (r.exceptionDetails) throw new Error(e.slice(0, 80) + ": " + JSON.stringify(r.exceptionDetails.exception || r.exceptionDetails).slice(0, 300)); return r.result.value; }
  const k = ++id; await ask(`(window.__r=window.__r||{},(async()=>(${e}))().then(v=>__r[${k}]={v},x=>__r[${k}]={x:String(x)}),1)`);
  const r = await until("an answer of the page: " + e.slice(0, 80), async () => { const s = await ask(`JSON.stringify(__r[${k}]||0)`); return JSON.parse(s); }, 20000); if (r.x) throw new Error(e.slice(0, 80) + ": " + r.x); return r.v;
};
const ok = (t) => console.log("ok  " + t);

(async () => {
  fs.rmSync(path.join(shots, "pet.json"), { force: true });
  // looks and settings of the version before
  const old = JSON.stringify({ list: [{ name: "Red", src: url(255, 0, 0), poses: [url(0, 255, 0), url(0, 0, 255), url(9, 9, 9)] }, { name: "Plain", src: url(0, 120, 120), move: "jump" }], pick: 0, moveMs: 900, size: "small", pos: { x: 100, y: 100 }, hidden: true });
  fs.writeFileSync(path.join(data, "screen-pet.json"), old);
  app = start();
  let s = await until("the pet", () => { const p = pet(); return p && p.looks === 2 && p; });
  assert.equal(fs.readFileSync(path.join(data, "screen-pet.json"), "utf8"), old); assert.ok(Math.abs(s.foot[0] / s.foot[1] - 205 / 280) < 0.01, "its place"); ok("looks, place and settings of the version before come along; its file stays");
  await send(DOWN, 1, s.foot[0], s.foot[1] - 30); await send(UP, 0, s.foot[0], s.foot[1] - 30); await send(DOWN, 1, s.foot[0], s.foot[1] - 30); await send(UP, 0, s.foot[0], s.foot[1] - 30);
  for (const k of [1, 2, 3, 0]) await until("pose " + k, () => pet().pic === k);
  await until("standing still", () => pet().next === 0); ok("a double-click plays the 4 poses in order, then nothing runs");
  const from = s.foot;
  await send(DOWN, 1, from[0], from[1] - 30); for (const d of [2, 30, 60]) await send(MOVE, 1, from[0] - d, from[1] - 30 - d); await send(UP, 0, from[0] - 60, from[1] - 90);
  s = await until("dropped", () => { const p = pet(); return p.foot[0] === from[0] - 60 && p.next === 0 && p; });
  assert.deepEqual(kept().foot, [from[0] - 60, from[1] - 60]); ok("dragging moves it and the place is kept");
  await pick(1001); await until("the jump", () => pet().next === 33); await until("the end of it", () => pet().next === 0); assert.equal(kept().pick, 1); ok("another look from the menu, with its own Move");
  const px = () => fs.statSync(path.join(shots, "pet.png")).size;
  await pick(7003); await until("extra large", () => kept().size === "xl"); await pick(7001); await until("normal", () => kept().size === "normal"); ok("size");
  await pick(5001); await until("static", () => kept().still === true); await pick(5000); ok("pose");
  await pick(6000); s = await until("the timer", () => { const p = pet(); return p.spots.length === 1 && p; }); fs.copyFileSync(path.join(shots, "pet.png"), path.join(shots, "timer.png"));
  const c = [(s.spots[0][0] + s.spots[0][2]) >> 1, (s.spots[0][1] + s.spots[0][3]) >> 1]; await send(DOWN, 1, ...c); await send(UP, 0, ...c); await until("no timer", () => pet().spots.length === 0 && kept().timer === null); ok("a timer, and its Stop button");

  if (!win) photo("pet-on-screen");
  if (!win && !mac) { s = pet(); tool("xdotool", "mousemove", s.foot[0], s.foot[1] - 30, "click", 3); await wait(700); photo("menu"); tool("xdotool", "key", "Escape"); await wait(400); }
  if (!win) console.log("    memory of the pet alone: " + Math.round(Number(tool("ps", "-o", "rss=", "-p", app.pid)) / 1024) + " MB");

  // the Manage window
  await pick(2); await page(); await until("its looks", () => js("[...document.querySelectorAll('.look input[type=text]')].map(x=>x.value).join()==='Red,Plain'")); ok("Manage looks opens with the looks in it");
  assert.equal(await js("pet.tab()"), "looks");
  fs.writeFileSync(path.join(data, "new look.png"), png(200, 0, 200)); fs.writeFileSync(path.join(data, "pick.txt"), path.join(data, "new look.png") + "\n");
  await js("document.getElementById('addPic').click()"); await until("the added picture", () => pet().looks === 3); ok("Add pictures");
  const big = { pcmLooks: 1, look: { list: [{ name: "Gift", src: url(255, 200, 0), poses: [url(1, 1, 1), url(2, 2, 2), url(3, 3, 3)] }], lists: [{ name: "Two", marks: ["|Gift"] }] } }, file = path.join(data, "looks.json"); fs.writeFileSync(file, JSON.stringify(big));
  fs.writeFileSync(path.join(data, "pick.txt"), file); await js("document.getElementById('importFile').click()"); await until("the imported look", () => pet().looks === 4 && kept().lists.length === 1); ok("Import a looks file, with its lists");
  const srv = http.createServer((q, r) => { if (q.url === "/page") { r.end("<html>"); } else if (q.url === "/no") { r.statusCode = 404; r.end(); } else r.end(fs.readFileSync(file)); }).listen(0, "127.0.0.1"); await new Promise((r) => srv.on("listening", r));
  const at = "http://127.0.0.1:" + srv.address().port;
  assert.equal(await js(`pet.fetchLooks('${at}/x.json').then(r=>JSON.parse(r.text).look.list[0].name)`), "Gift"); assert.equal(kept().link, at + "/x.json");
  assert.match(await js(`pet.fetchLooks('${at}/page').then(r=>r.error)`), /web page/); assert.match(await js(`pet.fetchLooks('${at}/no').then(r=>r.error)`), /404/); assert.match(await js("pet.fetchLooks('hello').then(r=>r.error)"), /link/); srv.close(); ok("looks from a link, and what goes wrong with links");
  // many looks: 24 MB both ways
  const t0 = Date.now(); assert.equal(await js("(async()=>{const s=await pet.get();const pad='x'.repeat(240000);const l=Array.from({length:100},(_,i)=>({...s.list[0],name:'Look '+i,day:i<2,pad}));const r=await pet.set({list:l,pick:5,turns:0,evil:1});return r.list.length+' '+r.pick+' '+('evil' in r)})()"), "100 5 false"); await until("100 looks", () => pet().looks === 100); ok("100 looks, 24 MB, saved and read back in " + (Date.now() - t0) + " ms");
  await js("pet.set({turns:-1,moveMs:900}).then(()=>1)"); const seen = new Set(); for (let i = 0; i < 60; i++) { seen.add(fs.readFileSync(path.join(shots, "pet.json"), "utf8").match(/"pic":(\d)/)?.[1]); await wait(50); } assert.ok(seen.size >= 3, [...seen].join()); await js("pet.set({turns:0}).then(()=>1)"); ok("switching by itself");
  await js("document.querySelector('[data-min]').click()"); await until("Stop in the window", () => js("document.getElementById('tStop').offsetParent !== null || !document.getElementById('tStop').hidden && !document.getElementById('tStop').disabled")); assert.ok(kept().timer);
  await js("document.getElementById('tStop').click()"); await until("the timer stopped from the window", () => kept().timer === null); ok("Start and Stop in the window");
  await js("pet.timer(0.03,'Tea is <ready> & hot').then(()=>1)"); s = await until("the end of the timer", () => { const p = pet(); return p.says && p; }, 6000); assert.equal(s.says, "Tea is <ready> & hot"); await wait(300); fs.copyFileSync(path.join(shots, "pet.png"), path.join(shots, "bubble.png")); s = pet();
  const b = [s.spots[0][0] + 9, s.spots[0][1] + 9]; await send(DOWN, 1, ...b); await send(UP, 0, ...b); await until("no bubble", () => !pet().says); ok("the timer's end is said in a bubble, a click closes it");
  assert.equal(await js("pet.reminders([{text:'Stretch',repeat:'once',at:Date.now()-5,h:1,m:1}]).then(s=>s.reminders[0].text)"), "Stretch"); await until("the reminder", () => pet().says === "Stretch", 17000); ok("a reminder comes");
  if (win) { const shot = await cdp("Page.captureScreenshot"); fs.writeFileSync(path.join(shots, "manage.png"), Buffer.from(shot.result.data, "base64")); } else photo("manage");
  await send(CLOSE, 0, 0, 0, "Screen-pet looks"); await closed(); assert.equal(app.exitCode, null); ok("closing the window ends its web view, the pet stays");
  await pick(1); await page(); await until("reminders", () => js("pet.tab().then(t=>t==='remind')")); ok("it opens a second time, on Timer & reminders"); await send(CLOSE, 0, 0, 0, "Screen-pet looks"); await closed();
  await pick(4); await wait(300);
  const two = start(); assert.equal(await Promise.race([two.gone, wait(5000).then(() => "still there")]), 0); await until("opened by the second start", async () => win ? (await json()).length > 0 : (await ask("1")) === 1, 20000); ok("a second start opens the first one's window and ends");
  await pick(5); assert.equal(await Promise.race([app.gone, wait(6000).then(() => "still there")]), 0); ok("Quit");
  app = start(); await until("it again", () => pet().looks === 100); assert.equal(kept().pick, 5); await pick(5); await app.gone; ok("everything is there after a restart");
})().then(() => 0, async (e) => { if (win) console.error("web views:", JSON.stringify(await json()), "\n" + tool("tasklist", "/fi", "imagename eq msedgewebview2.exe")); else photo("failed"); console.error(e, "exit code", app && app.exitCode); return 1; }).then(async (code) => {
  if (app && app.exitCode === null) app.kill(); if (win) ps.stdin.end(); await wait(1200); try { fs.rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (e) {} process.exit(code);
});
