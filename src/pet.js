// The pet window: wears the picked look, takes turns between the marked looks, plays each look's Move.
(function () {
  "use strict";
  const A = window.PcmRankyArt, me = document.getElementById("me");
  const css = document.createElement("style"); css.textContent = A.css; document.head.appendChild(css);
  let st = { list: [] }, shown = -1, shownKey = "", moveT = 0, lastSwitch = 0;

  const chain = () => A.ownChain(st);
  function current() { // the look to wear now: on the clock while taking turns, else the picked one
    const n = st.list.length; if (!n) return -1;
    const ch = chain(), ms = (Number(st.turns) || 0) * 60000;
    if (ms > 0 && ch.length > 1) return ch[Math.floor(Date.now() / ms) % ch.length];
    return Math.min(Math.max(0, Number(st.pick) || 0), n - 1);
  }
  function move() { // the look's own Move: its poses in order (ranky-art.js css), as long as the Move speed
    const ms = Number(st.moveMs) || 4000;
    me.style.setProperty("--rk-mvs", ms / 1000 + "s");
    me.classList.remove("rk-special"); void me.offsetWidth; me.classList.add("rk-special");
    clearTimeout(moveT); moveT = setTimeout(() => me.classList.remove("rk-special"), ms);
  }
  function paint() {
    document.body.classList.toggle("none", !st.list.length);
    const i = current(); if (i < 0) { me.innerHTML = ""; shown = -1; return; }
    const it = st.list[i], key = i + "|" + String(it.src).length + "|" + (it.stay || 0) + "|" + (it.name || "");
    if (key === shownKey) return;
    const first = shown < 0; shown = i; shownKey = key;
    try { me.innerHTML = A.ownSvg(it, "happy"); } catch (e) { me.innerHTML = ""; }
    if (!first) { lastSwitch = Date.now(); setTimeout(move, 60); }
  }
  setInterval(paint, 250);
  // Play moves: -1 all the time, N every N minutes (on the clock), 0 only on a switch or double-click
  let slotAt = -1;
  setInterval(() => {
    const e = Number(st.moveEvery) || 0, mv = Number(st.moveMs) || 4000; if (!e || document.body.classList.contains("run")) return;
    const per = e === -1 ? mv + 1000 : e * 60000, slot = Math.floor(Date.now() / per);
    if (slot === slotAt) return; const had = slotAt >= 0; slotAt = slot;
    if (had && Date.now() - lastSwitch > 800) move();
  }, 200);

  window.pet.get().then((s) => { st = s || st; paint(); });
  window.pet.onState((s) => { st = s || st; shownKey = ""; paint(); });

  // drag to move; double-click plays the Move; right-click opens the menu
  let down = null, moved = false;
  me.addEventListener("pointerdown", (e) => { if (e.button !== 0) return; me.setPointerCapture(e.pointerId); down = { x: e.screenX, y: e.screenY }; moved = false; window.pet.drag("start", e.screenX, e.screenY); });
  me.addEventListener("pointermove", (e) => {
    if (!down) return;
    if (!moved && Math.hypot(e.screenX - down.x, e.screenY - down.y) < 4) return;
    moved = true; document.body.classList.add("run"); window.pet.drag("move", e.screenX, e.screenY);
  });
  const up = (e) => {
    if (!down) return; down = null; window.pet.drag("end", e.screenX, e.screenY);
    document.body.classList.remove("run");
    if (moved) { document.body.classList.remove("land"); void me.offsetWidth; document.body.classList.add("land"); setTimeout(() => document.body.classList.remove("land"), 520); }
  };
  me.addEventListener("pointerup", up);
  me.addEventListener("lostpointercapture", (e) => { if (down) up(e); });
  me.addEventListener("dblclick", move);
  document.addEventListener("contextmenu", (e) => { e.preventDefault(); window.pet.menu(); });
  document.getElementById("empty").addEventListener("click", () => window.pet.menu());
})();
