// The pet window: wears the picked look, takes turns between the marked looks, plays each look's Move,
// shows the timer under it and a speech bubble for reminders. Kept light: one check a second, the timer ticks only while it runs.
(function () {
  "use strict";
  const A = window.PcmRankyArt, me = document.getElementById("me"), bub = document.getElementById("bub"), pill = document.getElementById("pill");
  const SIZES = { small: 90, normal: 130, large: 190, xl: 260 };
  const css = document.createElement("style"); css.textContent = A.css; document.head.appendChild(css);
  let st = { list: [] }, shownKey = "", moveT = 0, lastSwitch = 0, bubT = 0, tickT = 0, steps = [];

  function current() { // the look to wear now: on the clock while taking turns, else the picked one
    const n = st.list.length; if (!n) return -1;
    const d = st.list.map((x, k) => (x.day ? k : -1)).filter((k) => k >= 0), ch = d.length ? d : st.list.map((x, k) => k), t = Number(st.turns) || 0, ms = t === -1 ? (Number(st.moveMs) || 4000) + 1000 : t * 60000; // -1: after each Move, then 1 sec
    if (ms > 0 && ch.length > 1) return ch[Math.floor(Date.now() / ms) % ch.length];
    return Math.min(Math.max(0, Number(st.pick) || 0), n - 1);
  }
  function stopMove() { steps.forEach(clearTimeout); steps = []; clearTimeout(moveT); me.classList.remove("rk-special", "mvcss"); me.querySelectorAll(".rk-op0,.rk-op1,.rk-op2,.rk-op3").forEach((e) => { e.style.opacity = ""; }); }
  function move() { // the look's own Move, as long as the Move speed
    if (st.still) return;
    const ms = Number(st.moveMs) || 4000; stopMove();
    const ops = [0, 1, 2, 3].map((k) => me.querySelector(".rk-op" + k));
    if (me.querySelector(".rk-mv-poses") && ops.every(Boolean)) { // 4 poses: shown in turn from a timer, the same timing as ranky-art.js (4 redraws, not 60 a second)
      const show = (k) => ops.forEach((e, j) => { e.style.opacity = j === k ? "1" : "0"; });
      [0, 0.2, 0.46, 0.73].forEach((f, k) => steps.push(setTimeout(() => show(k), f * ms)));
      steps.push(setTimeout(stopMove, ms)); return;
    }
    me.style.setProperty("--rk-mvs", ms / 1000 + "s"); // a look without poses: its short CSS Move
    void me.offsetWidth; me.classList.add("rk-special", "mvcss");
    moveT = setTimeout(stopMove, ms);
  }
  let asking = "";
  async function paint() {
    document.body.classList.toggle("none", !st.list.length);
    document.body.classList.toggle("still", !!st.still);
    document.documentElement.style.setProperty("--px", (SIZES[st.size] || 130) + "px");
    const i = current(); if (i < 0) { me.innerHTML = ""; shownKey = ""; asking = ""; return; }
    const key = i + "|" + st.list[i].k + "|" + !!st.still;
    if (key === shownKey || key === asking) return;
    asking = key; const it = await window.pet.look(i); if (asking !== key) return; asking = "";
    if (!it) return;
    const first = !shownKey; shownKey = key; stopMove();
    // Static wears pose 1 (or the look's own chosen pose)
    try { me.innerHTML = A.ownSvg(st.still && it.poses && !it.stay ? Object.assign({}, it, { stay: 1 }) : it, "happy"); } catch (e) { me.innerHTML = ""; }
    if (!first) { lastSwitch = Date.now(); setTimeout(move, 60); }
  }
  setInterval(paint, 1000);
  // Play moves: -1 all the time, N every N minutes (on the clock), 0 only on a switch or double-click
  let slotAt = -1;
  setInterval(() => {
    const e = Number(st.moveEvery) || 0, mv = Number(st.moveMs) || 4000; if (!e || st.still || document.body.classList.contains("run")) return;
    const per = e === -1 ? mv + 1000 : e * 60000, slot = Math.floor(Date.now() / per);
    if (slot === slotAt) return; const had = slotAt >= 0; slotAt = slot;
    if (had && Date.now() - lastSwitch > 800) move();
  }, 500);

  // the timer under the pet: ticks once a second, only while it runs
  function tick() {
    clearTimeout(tickT); const t = st.timer;
    if (!t) { pill.classList.remove("on"); return; }
    const left = Math.max(0, t.end - Date.now()), m = Math.floor(left / 60000), s = Math.floor(left / 1000) % 60;
    document.getElementById("pt").textContent = "⏱ " + m + ":" + String(s).padStart(2, "0");
    pill.classList.add("on");
    if (left > 0) tickT = setTimeout(tick, 1000 - (Date.now() % 1000) + 5);
  }
  document.getElementById("pstop").onclick = () => window.pet.timer(0);
  function say(text, ms) { bub.textContent = text; bub.classList.add("on"); clearTimeout(bubT); bubT = setTimeout(() => bub.classList.remove("on"), ms || 60000); }
  bub.onclick = () => bub.classList.remove("on");
  window.pet.onSay((m) => { if (!m) return; say(String(m.text || ""), 60000); if (m.move) { move(); setTimeout(move, (Number(st.moveMs) || 4000) + 300); } });

  const take = (s) => { st = s || st; shownKey = ""; paint(); tick(); };
  window.pet.get().then(take);
  window.pet.onState(take);

  // clicks go through the see-through parts of the window; only the pet, its bubble and timer take them
  for (const el of [me, bub, pill, document.getElementById("empty")]) { el.addEventListener("mouseenter", () => window.pet.mouse(true)); el.addEventListener("mouseleave", () => { if (!down) window.pet.mouse(false); }); }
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
    if (moved && !st.still) { document.body.classList.remove("land"); void me.offsetWidth; document.body.classList.add("land"); setTimeout(() => document.body.classList.remove("land"), 520); }
  };
  me.addEventListener("pointerup", up);
  me.addEventListener("lostpointercapture", (e) => { if (down) up(e); });
  me.addEventListener("dblclick", move);
  document.addEventListener("contextmenu", (e) => { e.preventDefault(); window.pet.menu(); });
  document.getElementById("empty").addEventListener("click", () => window.pet.menu());
})();
