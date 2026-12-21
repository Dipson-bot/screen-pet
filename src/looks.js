// The Looks window: add pictures, split sheets, import a looks file, and choose what the pet wears.
(function () {
  "use strict";
  const A = window.PcmRankyArt, S = window.ScreenPetSheet, $ = (id) => document.getElementById(id);
  const css = document.createElement("style"); css.textContent = A.css; document.head.appendChild(css);
  const OK_SRC = /^data:image\/(png|gif|webp|jpeg|svg\+xml)[;,]/;
  const keyOf = (x) => (x.set || "") + "|" + (x.name || "");
  let st = { list: [], lists: [], listOn: -1 }, msgT = 0, guideShown = false;

  function say(t, err) { const m = $("msg"); m.textContent = t || ""; m.classList.toggle("err", !!err); clearTimeout(msgT); if (t) msgT = setTimeout(() => { m.textContent = ""; }, 12000); }
  async function put(patch) { st = await window.pet.set(patch); draw(); }
  const has = (c) => st.list.some((x) => (c.poses && x.poses && x.name && x.name === c.name && (!x.set || x.set === c.set)) || x.src === c.src);

  // a look made here gets its eyes (the face moods) and colour the same way as in the extension
  async function finish(x) {
    try { if (!("eyes" in x)) x.eyes = await S.findEyes(x.src); } catch (e) { x.eyes = null; }
    try { x.tone = await S.toneOf(x.aura || x.src); } catch (e) {}
    try { if (!x.mini) x.mini = await S.smallOf(x.src, 128, 0.7); } catch (e) {}
    x.badge = null; x.bv = 29; return x;
  }
  async function shrink(src) { // a big photo is kept at 512 px: enough for the largest pet size
    if (/^data:image\/(svg|gif)/.test(src)) return src;
    const img = new Image(); img.src = src; await img.decode();
    const m = Math.max(img.naturalWidth, img.naturalHeight); if (m <= 512 && src.length < 700000) return src;
    const k = Math.min(1, 512 / m), c = document.createElement("canvas"); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(img, 0, 0, c.width, c.height); return c.toDataURL("image/webp", 0.9);
  }

  // ---- Add pictures: each picture is one look; a green-screen background is cut out ----
  $("addPic").onclick = async () => {
    const files = await window.pet.openFile("pic"); if (!files.length) return;
    say("Adding " + files.length + " picture" + (files.length === 1 ? "" : "s") + "…");
    const add = [], bad = [];
    for (const f of files) {
      if (f.error || !OK_SRC.test(f.src || "")) { bad.push(f.name); continue; }
      try {
        let src = await shrink(f.src);
        const green = await isGreen(src); if (green) { const cut = await S.cutPoses(src, { cols: 1, cell: 0, title: "", looks: [{ name: "", group: "", note: "", y: 0, boxes: [green.box], cells: [green.cell] }] }); if (cut[0]) src = cut[0].src; }
        add.push(await finish({ src, name: f.name.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").slice(0, 40), set: "My pictures" }));
      } catch (e) { bad.push(f.name); }
    }
    const fresh = add.filter((x) => !has(x));
    if (fresh.length) await put({ list: st.list.concat(fresh), pick: st.list.length });
    say((fresh.length ? "Added " + fresh.length + " look" + (fresh.length === 1 ? "" : "s") + "." : "Those pictures are already added.") + (bad.length ? " Couldn’t read " + bad.join(", ") + "." : ""), !fresh.length && bad.length);
  };
  async function isGreen(src) { // mostly #00FF00 around the edge: a green-screen picture
    const img = new Image(); img.src = src; await img.decode();
    const w = img.naturalWidth, h = img.naturalHeight, c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0);
    const D = g.getImageData(0, 0, w, h).data, gr = (x, y) => { const p = (y * w + x) * 4; return D[p + 3] > 200 && D[p + 1] > 160 && D[p + 1] - Math.max(D[p], D[p + 2]) > 90; };
    let n = 0, t = 0; for (let x = 0; x < w; x += 4) { t += 2; n += gr(x, 0) + gr(x, h - 1); } for (let y = 0; y < h; y += 4) { t += 2; n += gr(0, y) + gr(w - 1, y); }
    if (n / t < 0.8) return null;
    return { box: [0, 0, w, h], cell: [0, 0, w, h] };
  }

  // ---- Split a sheet ----
  let sheet = null, cuts = [];
  const sp = $("split");
  $("addSheet").onclick = async () => {
    const files = await window.pet.openFile("pic"); if (!files.length) return;
    const f = files[0]; if (f.error || !OK_SRC.test(f.src || "")) return say("Couldn’t read " + f.name + ".", true);
    sheet = { src: f.src, name: f.name.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").replace(/\s*anime avatars\s*$/i, "").trim().slice(0, 40) };
    cuts = []; $("cuts").innerHTML = ""; $("cutBtns").hidden = true; sp.classList.add("on"); $("splitTitle").textContent = "Split " + f.name;
    const meta = S.sheetList(sheet.src);
    if (meta) { $("splitAsk").hidden = true; await cut(meta, "poses"); } // a named sheet knows its own looks
    else { $("splitAsk").hidden = false; $("splitMsg").textContent = ""; }
    sp.scrollIntoView({ behavior: "smooth" });
  };
  async function cut(meta, kind) {
    $("splitMsg").textContent = "Finding the looks…"; $("cutGo").disabled = true;
    try {
      if (kind === "poses") cuts = await S.cutPoses(sheet.src, meta);
      else cuts = (await S.sliceSheet(sheet.src)).map((c, k) => Object.assign(c, { set: sheet.name || "My sheet", name: (meta && meta.names && meta.names[k]) || (sheet.name || "Look") + " " + (k + 1) }));
      for (const c of cuts) { if (!c.set) c.set = sheet.name || "My sheet"; await finish(c); }
      $("splitAsk").hidden = true;
      $("cuts").innerHTML = ""; cuts.forEach((c, i) => {
        const l = document.createElement("label"), b = document.createElement("input"), im = document.createElement("img"), s = document.createElement("span");
        b.type = "checkbox"; b.checked = !has(c); b.dataset.i = i; im.src = c.src; im.alt = ""; s.textContent = c.name + (c.poses ? " · 4 poses" : "") + (has(c) ? " (added)" : "");
        l.append(b, im, s); $("cuts").append(l);
      });
      $("cutBtns").hidden = !cuts.length;
      $("splitMsg").textContent = cuts.length ? "Found " + cuts.length + " look" + (cuts.length === 1 ? "" : "s") + ". Untick any you don’t want." : "No looks found on this sheet.";
    } catch (e) { $("splitMsg").textContent = "Couldn’t split this sheet: " + String((e && e.message) || e); }
    finally { $("cutGo").disabled = false; }
  }
  $("cutGo").onclick = async () => {
    const kind = document.querySelector("input[name=kind]:checked").value, names = $("names").value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).slice(0, 60);
    if (kind === "plain") return cut({ names }, "plain");
    // rows of 4 poses: the number of rows from the names, else from the picture's shape (square cells)
    const img = new Image(); img.src = sheet.src; await img.decode();
    const rows = names.length || Math.max(1, Math.round(img.naturalHeight / (img.naturalWidth / 4)));
    const nm = Array.from({ length: rows }, (_, k) => names[k] || (sheet.name || "Look") + " " + (k + 1));
    cut(await S.gridMeta(sheet.src, { series: sheet.name, names: nm }), "poses");
  };
  const closeSplit = () => { sp.classList.remove("on"); sheet = null; cuts = []; $("cuts").innerHTML = ""; $("names").value = ""; };
  $("cutCancel").onclick = closeSplit; $("cutCancel2").onclick = closeSplit;
  $("cutAdd").onclick = async () => {
    const pick = [...$("cuts").querySelectorAll("input:checked")].map((b) => cuts[Number(b.dataset.i)]).filter(Boolean);
    if (!pick.length) return say("Tick at least one look.", true);
    // a look already added is replaced (same name in the same set), the rest are added
    const list = st.list.slice(); let added = 0;
    for (const c of pick) { const j = list.findIndex((x) => x.name === c.name && (x.set || "") === (c.set || "") && c.poses && x.poses); if (j >= 0) list[j] = Object.assign({}, c, { day: list[j].day }); else { list.push(c); added++; } }
    await put({ list }); closeSplit(); say("Added " + added + " look" + (added === 1 ? "" : "s") + (pick.length > added ? ", replaced " + (pick.length - added) : "") + ".");
  };

  // ---- Import a looks file (Export my looks in Personal ClickUp Manager makes one) ----
  $("importFile").onclick = async () => { const files = await window.pet.openFile("json"); if (files.length) say(await take(files[0].text)); };
  $("getLink").onclick = async () => {
    const link = $("link").value.trim(); if (!link) { $("linkMsg").textContent = "Paste the link first."; return; }
    $("getLink").disabled = true; $("linkMsg").textContent = "Downloading the looks…";
    try { const r = await window.pet.fetchLooks(link); $("linkMsg").textContent = r.error ? r.error : await take(r.text); }
    finally { $("getLink").disabled = false; }
  };
  const turnsOf = (o) => (o.turnsMove ? -1 : Math.max(0, Math.min(1440, Number(o.turns) || 0))); // the extension's "each Move, then 1 sec" is -1 here
  async function take(text) { // a looks file (Export my looks in Personal ClickUp Manager makes one): adds only the looks you don't have yet
    let d; try { d = JSON.parse(text); } catch (e) { return "That isn’t a looks file."; }
    const L = d && d.pcmLooks === 1 && d.look && Array.isArray(d.look.list) ? d.look : null; if (!L) return "That isn’t a looks file.";
    const img = (v) => typeof v === "string" && OK_SRC.test(v), txt = (v) => (typeof v === "string" ? v.slice(0, 120) : undefined);
    const clean = L.list.slice(0, 2000).filter((x) => x && img(x.src)).map((x) => { const y = { src: x.src, name: txt(x.name), set: txt(x.set), group: txt(x.group), note: txt(x.note), day: false };
      for (const k of ["mini", "small", "body", "aura"]) if (img(x[k])) y[k] = x[k];
      for (const k of ["poses", "smallPoses"]) if (Array.isArray(x[k]) && x[k].every(img)) y[k] = x[k].slice(0, 8);
      if (x.pin) y.pin = true;
      for (const k of ["eyes", "tail", "move", "tone", "bv", "stay"]) if (x[k] !== undefined && JSON.stringify(x[k]).length < 2000000) y[k] = x[k];
      return y; });
    const fresh = !st.list.length, list = st.list.slice(), lists = (st.lists || []).slice(); let added = 0, nl = 0;
    for (const y of clean) if (!list.some((x) => (y.poses && x.poses && x.name && x.name === y.name && (!x.set || x.set === y.set)) || x.src === y.src)) { list.push(y); added++; }
    for (const l of Array.isArray(L.lists) ? L.lists : []) if (l && typeof l.name === "string" && Array.isArray(l.marks) && lists.length < 30 && !lists.some((m) => m.name.toLowerCase() === l.name.toLowerCase())) { lists.push({ name: l.name.slice(0, 40), marks: l.marks.filter((k) => typeof k === "string").slice(0, 2000), turns: turnsOf(l) }); nl++; }
    const patch = { list, lists };
    const P = fresh && d.prefs && typeof d.prefs === "object" ? d.prefs : null; // their switch and move setup, only when this app has no looks yet
    if (P) {
      patch.turns = turnsOf(P);
      if ([900, 1500, 2500, 4000].includes(Number(P.moveMs))) patch.moveMs = Number(P.moveMs);
      if (Number.isFinite(Number(P.moveEvery))) patch.moveEvery = Math.max(-1, Math.min(240, Number(P.moveEvery)));
      const k = lists.findIndex((l) => typeof P.list === "string" && l.name.toLowerCase() === P.list.toLowerCase());
      if (k >= 0) { patch.listOn = k; const m = new Set(lists[k].marks); list.forEach((x) => { x.day = m.has(keyOf(x)); }); }
    }
    await put(patch);
    return added || nl ? "Added " + added + " look" + (added === 1 ? "" : "s") + (nl ? " and " + nl + " saved list" + (nl === 1 ? "" : "s") : "") + "." + (P ? " Switching and moves are set up the same way as the file." : "") : "You already have all of these looks.";
  }

  // ---- settings row ----
  // ---- switching: every change saves at once and says so ----
  let swT = 0;
  function swSay(t, err) { const m = $("swMsg"); m.textContent = t || ""; m.classList.toggle("err", !!err); clearTimeout(swT); if (t) swT = setTimeout(() => { m.textContent = ""; }, 6000); }
  async function save(patch, note) { await put(patch); swSay(note || "Saved."); }
  const num = (id, k) => { $(id).onchange = () => save({ [k]: Number($(id).value) }); };
  num("turns", "turns"); num("every", "moveEvery"); num("speed", "moveMs");
  $("size").onchange = () => save({ size: $("size").value });
  $("still").onchange = () => save({ still: $("still").value === "1" });
  const marks = () => st.list.filter((x) => x.day).map(keyOf);
  $("lists").onchange = () => {
    const k = Number($("lists").value); nameBox(false);
    if (k < 0) return save({ listOn: -1 }, "No list chosen. Your marks stay as they are.");
    const l = st.lists[k]; if (!l) return; const m = new Set(l.marks);
    save({ listOn: k, list: st.list.map((x) => Object.assign({}, x, { day: m.has(keyOf(x)) })), turns: l.turns || st.turns || 5 }, "Using “" + l.name + "”.");
  };
  let nameMode = "";
  function nameBox(mode, value) { nameMode = mode || ""; $("lName").hidden = !mode; if (mode) { $("lNameIn").value = value || ""; $("lNameIn").focus(); $("lNameIn").select(); } }
  $("lNew").onclick = async () => { await put({ list: st.list.map((x) => Object.assign({}, x, { day: false })), listOn: -1 }); nameBox("new"); swSay("Marks cleared. Name the new list, then tick Switch on its looks and press Save changes."); };
  $("lSave").onclick = () => { if (!marks().length) return swSay("Mark some looks first: tick Switch on them, or use Mark a group.", true); nameBox("new"); };
  $("lRen").onclick = () => { const l = st.lists[st.listOn]; if (l) nameBox("ren", l.name); };
  $("lCancel").onclick = () => nameBox(false);
  $("lNameIn").onkeydown = (e) => { if (e.key === "Enter") $("lOk").click(); if (e.key === "Escape") nameBox(false); };
  $("lOk").onclick = async () => {
    const nm = $("lNameIn").value.trim().slice(0, 40); if (!nm) return swSay("Give the list a name.", true);
    const lists = st.lists.map((l) => Object.assign({}, l)), k = st.listOn;
    if (lists.some((l, j) => l.name.toLowerCase() === nm.toLowerCase() && !(nameMode === "ren" && j === k))) return swSay("There is already a list called “" + nm + "”.", true);
    if (nameMode === "ren") { if (!lists[k]) return; lists[k].name = nm; nameBox(false); return save({ lists }, "Renamed to “" + nm + "”."); }
    if (lists.length >= 30) return swSay("You have 30 lists: delete one first.", true);
    lists.push({ name: nm, marks: marks(), turns: st.turns || 5 }); nameBox(false);
    save({ lists, listOn: lists.length - 1, turns: st.turns || 5 }, "Saved the list “" + nm + "” with " + lists[lists.length - 1].marks.length + " looks.");
  };
  $("lUpd").onclick = () => { const l = st.lists[st.listOn]; if (!l) return; const lists = st.lists.slice(); lists[st.listOn] = Object.assign({}, l, { marks: marks(), turns: st.turns }); save({ lists }, "Saved changes to “" + l.name + "” (" + lists[st.listOn].marks.length + " looks)."); };
  $("lDel").onclick = () => { const b = $("lDel"), l = st.lists[st.listOn]; if (!l) return;
    if (!b.dataset.sure) { b.dataset.sure = "1"; b.textContent = "Sure? Delete “" + l.name + "”"; setTimeout(() => { delete b.dataset.sure; drawSw(); }, 4000); return; }
    delete b.dataset.sure; save({ lists: st.lists.filter((_, j) => j !== st.listOn), listOn: -1 }, "Deleted the list “" + l.name + "”. Your marks stay as they are."); };
  $("gMark").onclick = () => { const s = $("gSet").value, w = $("gWho").value; let n = 0;
    const list = st.list.map((x) => { const on = (s === "*" || (x.set || "") === s) && (w === "*" || (w === "pin" ? !!x.pin : (x.group || "") === w)); if (on) n++; return Object.assign({}, x, { day: on }); });
    if (!n) return swSay("No looks match that.", true);
    save({ list, turns: st.turns || 5 }, "Marked " + n + " look" + (n === 1 ? "" : "s") + "." + (st.listOn >= 0 && st.lists[st.listOn] ? " Press Save changes to keep them in “" + st.lists[st.listOn].name + "”." : ""));
  };
  $("gClear").onclick = () => save({ list: st.list.map((x) => Object.assign({}, x, { day: false })) }, "Marks cleared: the pet now wears only the look marked Wearing.");
  $("q").oninput = () => draw();
  const TURN = { "-1": "after each Move", "0.5": "every 30 seconds", "1": "every minute", "60": "every hour" };
  function drawSw() {
    const n = st.list.length, m = st.list.filter((x) => x.day).length, t = Number(st.turns) || 0, l = st.lists[st.listOn];
    const changed = l && (marks().join("\n") !== l.marks.slice().filter((k) => st.list.some((x) => keyOf(x) === k)).join("\n"));
    $("swNow").textContent = n < 2 ? "Add 2 or more looks to switch between them." : !t ? "Switching is off: the pet wears the look marked Wearing." :
      "Switching between " + (m || n) + (m ? " marked" : " (all)") + ((m || n) === 1 ? " look, " : " looks, ") + (TURN[String(t)] || "every " + t + " minutes") + (l ? ", list “" + l.name + "”" + (changed ? " (changed: press Save changes to keep it)" : "") : "") + ".";
    for (const id of ["lUpd", "lRen", "lDel"]) $(id).hidden = !l;
    if (l) { $("lUpd").textContent = "Save changes to “" + l.name + "”"; $("lUpd").classList.toggle("pri", !!changed); if (!$("lDel").dataset.sure) $("lDel").textContent = "Delete “" + l.name + "”"; }
    const sets = [...new Set(st.list.map((x) => x.set || ""))], gs = $("gSet"), keep = gs.value;
    gs.replaceChildren(el("option", { value: "*", text: "All sets" }), ...sets.map((s) => el("option", { value: s, text: s || "My other looks" }))); gs.value = sets.includes(keep) ? keep : "*";
  }

  // ---- the looks, one section per set ----
  function el(tag, attrs, kids) { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs || {})) { if (k === "text") e.textContent = v; else if (k.startsWith("on")) e[k] = v; else e.setAttribute(k, v); } (kids || []).forEach((c) => c && e.append(c)); return e; }
  function draw() {
    const sel = (id, v) => { const s = $(id); s.value = String(v); if (s.value !== String(v)) s.selectedIndex = 0; };
    if (!st.guided && !guideShown) { guideShown = true; $("guide").hidden = false; }
    sel("still", st.still ? 1 : 0); if (document.activeElement !== $("link") && !$("link").value) $("link").value = st.link || ""; $("getLink").textContent = st.link && $("link").value.trim() === st.link ? "Update from link" : "Get looks"; drawRem();
    sel("turns", st.turns || 0); sel("every", st.moveEvery || 0); sel("speed", st.moveMs || 4000); sel("size", st.size || "normal");
    $("lists").replaceChildren(el("option", { value: "-1", text: st.lists.length ? "Choose a saved list…" : "None saved yet" }), ...st.lists.map((l, k) => el("option", { value: String(k), text: l.name + " (" + l.marks.length + ")" })));
    $("lists").value = String(st.listOn >= 0 && st.lists[st.listOn] ? st.listOn : -1);
    drawSw();
    const box = $("looks"); box.replaceChildren();
    if (!st.list.length) { box.append(el("div", { class: "empty", text: "No looks yet. Add pictures, split a sheet, or import a looks file." })); return; }
    const q = $("q").value.trim().toLowerCase(), hit = (x) => !q || [x.name, x.set, x.group, x.pin ? "pinned" : ""].some((v) => String(v || "").toLowerCase().includes(q));
    const sets = [...new Set(st.list.map((x) => x.set || ""))]; let shown = 0;
    for (const s of sets) {
      const grid = el("div", { class: "grid" });
      st.list.forEach((x, i) => { if ((x.set || "") !== s || !hit(x)) return; grid.append(card(x, i)); shown++; });
      if (grid.children.length) box.append(el("div", { class: "set", text: s || "My looks" }), grid);
    }
    if (!shown) box.append(el("div", { class: "empty", text: "No looks match “" + q + "”." }));
  }
  function change(i, fn, note) { const list = st.list.slice(), y = Object.assign({}, list[i]); fn(y); list[i] = y; return save({ list }, note); }
  function card(x, i) {
    const pic = el("div", { class: "pic", title: "Click: wear this look. Double-click: play its Move." }); try { pic.innerHTML = A.ownSvg(x, "happy"); } catch (e) {}
    pic.onclick = () => save({ pick: i }, "Wearing " + (x.name || "this look") + ".");
    pic.ondblclick = () => { pic.classList.remove("rk-special"); void pic.offsetWidth; pic.style.setProperty("--rk-mvs", (st.moveMs || 4000) / 1000 + "s"); pic.classList.add("rk-special"); setTimeout(() => pic.classList.remove("rk-special"), st.moveMs || 4000); };
    const name = el("input", { type: "text", value: x.name || "", maxlength: "40", "aria-label": "Name of this look", title: "Type a new name; it saves when you press Enter or click away" });
    name.onkeydown = (e) => { if (e.key === "Enter") name.blur(); };
    name.onchange = () => { const v = name.value.trim().slice(0, 40) || "My look"; change(i, (y) => { y.name = v; }, "Renamed to “" + v + "”."); };
    const star = el("button", { type: "button", class: "star" + (x.pin ? " on" : ""), text: x.pin ? "★" : "☆", title: x.pin ? "Pinned: click to unpin" : "Pin (for Mark a group › Pinned)", "aria-pressed": String(!!x.pin) });
    star.onclick = () => change(i, (y) => { if (y.pin) delete y.pin; else y.pin = true; }, x.pin ? "Unpinned." : "Pinned ★.");
    const mark = el("input", { type: "checkbox" }); mark.checked = !!x.day;
    mark.onchange = () => change(i, (y) => { y.day = mark.checked; }, mark.checked ? "Marked to switch." : "Unmarked.");
    const row1 = el("div", { class: "row" }, [star, el("label", { class: "chk", title: "Takes turns with the other marked looks" }, [mark, document.createTextNode("Switch")])]);
    if (x.poses && x.poses.length) {
      const pose = el("select", { "aria-label": "Poses" }, [el("option", { value: "0", text: "Poses: all 4" })].concat([1, 2, 3, 4].map((n) => el("option", { value: String(n), text: "Pose " + n + " only" }))));
      pose.value = String(x.stay || 0);
      pose.onchange = () => change(i, (y) => { if (Number(pose.value)) y.stay = Number(pose.value); else delete y.stay; });
      row1.append(pose);
    }
    const del = el("button", { type: "button", text: "Delete", title: "Remove this look" });
    del.onclick = () => { if (del.dataset.sure) { const list = st.list.filter((_, k) => k !== i); save({ list, pick: Math.min(st.pick, list.length - 1) }, "Deleted."); } else { del.dataset.sure = "1"; del.textContent = "Sure?"; setTimeout(() => { del.dataset.sure = ""; del.textContent = "Delete"; }, 3000); } };
    const wear = el("button", { type: "button", text: i === st.pick ? "Wearing" : "Wear" }); wear.disabled = i === st.pick; wear.onclick = () => save({ pick: i }, "Wearing " + (x.name || "this look") + ".");
    return el("div", { class: "look" + (i === st.pick ? " on" : "") }, [pic, el("div", { class: "lbl", text: "Name" }), name, row1, el("div", { class: "row" }, [wear, del])]);
  }

  $("link").oninput = () => { $("getLink").textContent = st.link && $("link").value.trim() === st.link ? "Update from link" : "Get looks"; };

  // ---- first-run guide ----
  $("gotIt").onclick = () => { $("guide").hidden = true; if (!st.guided) put({ guided: true }); };
  $("helpBtn").onclick = () => { tab("looks"); $("guide").hidden = !$("guide").hidden; if (!$("guide").hidden) $("guide").scrollIntoView({ behavior: "smooth" }); };

  // ---- tabs ----
  function tab(t) { document.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === t))); document.querySelectorAll("[data-pane]").forEach((p) => { p.hidden = p.dataset.pane !== t; }); }
  document.querySelectorAll("[data-tab]").forEach((b) => { b.onclick = () => tab(b.dataset.tab); });
  window.pet.tab().then(tab); window.pet.onTab(tab);

  // ---- timer ----
  let remT = 0;
  const startT = (min) => { min = Math.round(Number(min)); if (!(min > 0 && min <= 1440)) { $("tMsg").textContent = "Type minutes from 1 to 1440."; return; } $("tMsg").textContent = ""; window.pet.timer(min, $("tLabel").value.trim() || ""); };
  document.querySelectorAll("[data-min]").forEach((b) => { b.onclick = () => startT(b.dataset.min); });
  $("tStart").onclick = () => startT($("tMin").value); $("tStop").onclick = () => window.pet.timer(0);
  // ---- reminders ----
  $("rH").replaceChildren(...Array.from({ length: 24 }, (_, h) => el("option", { value: String(h), text: String(h).padStart(2, "0") })));
  $("rM").replaceChildren(...Array.from({ length: 12 }, (_, k) => el("option", { value: String(k * 5), text: String(k * 5).padStart(2, "0") })));
  { const n = new Date(Date.now() + 15 * 60000); $("rH").value = String(n.getHours()); $("rM").value = String(Math.floor(n.getMinutes() / 5) * 5); }
  const hm = (r) => String(r.h).padStart(2, "0") + ":" + String(r.m).padStart(2, "0");
  const REP = { once: "once", daily: "every day", weekdays: "weekdays" };
  $("rAdd").onclick = async () => {
    const text = $("rText").value.trim(); if (!text) { $("rMsg").textContent = "Type what to remind you about."; return; }
    const h = Number($("rH").value), m = Number($("rM").value), rep = $("rRep").value, r = { id: String(Date.now()), text, h, m, repeat: rep };
    if (rep === "once") { const d = new Date(); d.setHours(h, m, 0, 0); if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1); r.at = d.getTime(); }
    else { const n = new Date(); if (n.getHours() * 60 + n.getMinutes() >= h * 60 + m) r.last = n.getFullYear() + "-" + (n.getMonth() + 1) + "-" + n.getDate(); } // already past today: starts tomorrow
    st = await window.pet.reminders((st.reminders || []).concat([r])); $("rText").value = ""; $("rMsg").textContent = "Added: " + hm(r) + ", " + REP[rep] + "."; drawRem();
  };
  function drawRem() {
    const t = st.timer; clearTimeout(remT);
    if (t) { const left = Math.max(0, t.end - Date.now()); $("tNow").textContent = "Running: " + Math.floor(left / 60000) + ":" + String(Math.floor(left / 1000) % 60).padStart(2, "0") + " left" + (t.label && !/ minutes are up!$/.test(t.label) ? " (" + t.label + ")" : ""); remT = setTimeout(drawRem, 1000); }
    else $("tNow").textContent = "No timer running.";
    $("tStop").hidden = !t;
    const box = $("rList"); box.replaceChildren();
    const rs = st.reminders || []; if (!rs.length) { box.append(el("p", { class: "msg", text: "No reminders yet." })); return; }
    rs.forEach((r, i) => {
      const when = r.repeat === "once" ? new Date(r.at).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }) + " " + hm(r) : hm(r) + ", " + REP[r.repeat];
      const del = el("button", { type: "button", text: "Delete" }); del.onclick = async () => { st = await window.pet.reminders(rs.filter((_, k) => k !== i)); drawRem(); };
      const tog = el("button", { type: "button", text: r.off ? (r.repeat === "once" ? "Done" : "Turn on") : "Turn off" }); tog.disabled = r.off && r.repeat === "once";
      tog.onclick = async () => { st = await window.pet.reminders(rs.map((x, k) => (k === i ? Object.assign({}, x, { off: !x.off }) : x))); drawRem(); };
      box.append(el("div", { class: "rem" + (r.off ? " off" : "") }, [el("span", { text: r.text }), el("small", { text: when }), tog, del]));
    });
  }

  // a Drive link the person just copied (for example from a team message) is filled in for them
  async function fromClip() { if ($("link").value.trim() || document.activeElement === $("link")) return; const l = await window.pet.clipLink(); if (l && l !== st.link && !$("link").value.trim()) { $("link").value = l; $("getLink").textContent = "Get looks"; $("linkMsg").textContent = "Filled in from the link you copied. Press Get looks."; } }
  window.addEventListener("focus", fromClip);

  window.pet.get().then((s) => { st = s; draw(); fromClip(); });
  window.pet.onState((s) => { const typing = document.activeElement && document.activeElement.tagName === "INPUT" && document.activeElement.type === "text"; st = s; if (!typing) draw(); });
})();
