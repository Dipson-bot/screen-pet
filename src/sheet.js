// Copied from the Personal ClickUp Manager extension (pet.js) by scripts/sync-shared.js: do not edit here.
(function () {
  "use strict";
  async function findEyes(src) {
    try {
      const img = new Image(); img.src = src; await img.decode();
      const W = img.naturalWidth || 512, H = img.naturalHeight || 512, k = Math.min(1, 256 / Math.max(W, H)), w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
      const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(img, 0, 0, w, h);
      const D = x.getImageData(0, 0, w, h).data, N = w * h;
      const isDark = (p) => { const i = p * 4; return D[i + 3] > 200 && D[i] * 0.3 + D[i + 1] * 0.59 + D[i + 2] * 0.11 < 70 && Math.max(D[i], D[i + 1], D[i + 2]) < 130; }; // dark navy visors count
      const bright = new Uint8Array(N); for (let p = 0; p < N; p++) { const i = p * 4; if (D[i + 3] > 200 && (D[i] + D[i + 1] + D[i + 2]) / 3 > 140) bright[p] = 1; }
      const lab = new Int32Array(N).fill(-1), blobs = [], st = [];
      for (let p0 = 0; p0 < N; p0++) { if (!bright[p0] || lab[p0] >= 0) continue; const C = { n: 0, x0: w, y0: h, x1: 0, y1: 0 }; lab[p0] = blobs.length; st.push(p0);
        while (st.length) { const p = st.pop(), px = p % w, py = (p / w) | 0; C.n++; if (px < C.x0) C.x0 = px; if (px > C.x1) C.x1 = px; if (py < C.y0) C.y0 = py; if (py > C.y1) C.y1 = py;
          for (const q of [p - 1, p + 1, p - w, p + w]) if (q >= 0 && q < N && Math.abs((q % w) - px) <= 1 && bright[q] && lab[q] < 0) { lab[q] = blobs.length; st.push(q); } }
        blobs.push(C); }
      // an eye: a bright spot, not too big, in the top part, with dark visor all around it (ring outside its glow)
      const eyes = [];
      for (const C of blobs) { const bw = C.x1 - C.x0 + 1, bh = C.y1 - C.y0 + 1; if (C.n < 5 || bw > w * 0.16 || bh > h * 0.2 || (C.y0 + C.y1) / 2 > h * 0.75) continue;
        for (const f of [0.4, 0.8, 1.2]) { // wide glows (blue eyes) need the ring further out
        const m = Math.max(2, Math.round(Math.max(bw, bh) * f)); let dk = 0, all = 0, r = 0, g = 0, b = 0;
        for (let y = C.y0 - m; y <= C.y1 + m; y++) for (let x = C.x0 - m; x <= C.x1 + m; x++) { if (y >= C.y0 - m + 1 && y <= C.y1 + m - 1 && x >= C.x0 - m + 1 && x <= C.x1 + m - 1) continue;
          all++; if (x < 0 || y < 0 || x >= w || y >= h) continue; const p = y * w + x; if (isDark(p)) { dk++; r += D[p * 4]; g += D[p * 4 + 1]; b += D[p * 4 + 2]; } }
        if (dk / all >= 0.75) { eyes.push(Object.assign(C, { m, lid: [r / dk, g / dk, b / dk] })); break; } } }
      let best = null;
      for (let i = 0; i < eyes.length; i++) for (let j = 0; j < eyes.length; j++) { const A = eyes[i], B = eyes[j]; if (A.x1 >= B.x0) continue;
        const aw = (A.x1 - A.x0 + B.x1 - B.x0 + 2) / 2, ah = (A.y1 - A.y0 + B.y1 - B.y0 + 2) / 2, gap = B.x0 - A.x1;
        if (A.n > B.n * 2.2 || B.n > A.n * 2.2 || Math.abs((A.y0 + A.y1) - (B.y0 + B.y1)) / 2 > ah * 0.6 || gap < aw * 0.2 || gap > aw * 3.5) continue;
        if (!best || A.n + B.n > best[0].n + best[1].n) best = [A, B]; }
      if (!best) return null;
      const [A, B] = best, lc = A.lid.map((v, i) => Math.round((v + B.lid[i]) / 2)), lid = "rgb(" + lc.join(",") + ")";
      // room to look: dark pixels beside each eye, after its glow
      const run = (x, y, dx) => { let n = 0, skip = A.m; for (let X = x + dx; X >= 0 && X < w && n < 40; X += dx) { if (isDark(y * w + X)) { n++; skip = 0; } else if (skip-- > 0) continue; else break; } return n; };
      const spots = [A, B];
      const S = Math.max(w, h), ox = (S - w) / 2, oy = (S - h) / 2, pc = (v) => Math.round(v * 10000 / S) / 100;
      const full = document.createElement("canvas"), fx = full.getContext("2d");
      const e = spots.map((C) => { const m = Math.max(1, C.m), x0 = Math.max(0, C.x0 - m), y0 = Math.max(0, C.y0 - m), x1 = Math.min(w - 1, C.x1 + m), y1 = Math.min(h - 1, C.y1 + m);
        const sx = x0 / k, sy = y0 / k, sw = (x1 - x0 + 1) / k, sh = (y1 - y0 + 1) / k; full.width = Math.max(1, Math.round(sw)); full.height = Math.max(1, Math.round(sh));
        fx.clearRect(0, 0, full.width, full.height); fx.drawImage(img, sx, sy, sw, sh, 0, 0, full.width, full.height);
        return [pc(x0 + ox), pc(y0 + oy), pc(x1 - x0 + 1), pc(y1 - y0 + 1), full.toDataURL("image/webp", 0.9)]; });
      // how far the eyes may look before they leave the visor
      const room = Math.min(run(A.x0, Math.round((A.y0 + A.y1) / 2), -1), run(B.x1, Math.round((B.y0 + B.y1) / 2), 1)) - Math.round(A.m * 0.6);
      let cr = 0, cg = 0, cb = 0, cn = 0; const ia = blobs.indexOf(A), ib = blobs.indexOf(B);
      for (let p = 0; p < N; p++) if (lab[p] === ia || lab[p] === ib) { cr += D[p * 4]; cg += D[p * 4 + 1]; cb += D[p * 4 + 2]; cn++; }
      const col = "rgb(" + [cr, cg, cb].map((v) => Math.round(v / cn)).join(",") + ")";
      return { lid, c: col, s: Math.round(Math.max(0, Math.min(3, pc(room) - 0.6)) * 100) / 100, e };
    } catch { return null; }
  }
  async function findBadge(src, eyes, hint) { // hint {c: [x, y] %, d}: where the other looks of the sheet have their logo
    try {
      const img = new Image(); img.src = src; await img.decode();
      const W = img.naturalWidth || 512, H = img.naturalHeight || 512, k = Math.min(1, 256 / Math.max(W, H)), w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
      const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(img, 0, 0, w, h);
      const D = x.getImageData(0, 0, w, h).data, N = w * h, S = Math.max(w, h), ox = (S - w) / 2, oy = (S - h) / 2;
      const E = eyes && eyes.e, mx = E ? ((E[0][0] + E[1][0] + E[1][2]) / 2) / 100 * S - ox : w / 2, ey = E ? (E[0][1] + E[0][3]) / 100 * S - oy : h * 0.35;
      const light = new Uint8Array(N); for (let p = 0; p < N; p++) { const i = p * 4; if (D[i + 3] > 200 && D[i] * 0.3 + D[i + 1] * 0.59 + D[i + 2] * 0.11 > 200 && Math.max(D[i], D[i + 1], D[i + 2]) - Math.min(D[i], D[i + 1], D[i + 2]) < 70) light[p] = 1; }
      const lab = new Int32Array(N).fill(-1), st = []; let best = null, bd = Infinity;
      for (let p0 = 0; p0 < N; p0++) { if (!light[p0] || lab[p0] >= 0) continue; const C = { n: 0, x0: w, y0: h, x1: 0, y1: 0 }; lab[p0] = 1; st.push(p0);
        while (st.length) { const p = st.pop(), px = p % w, py = (p / w) | 0; C.n++; if (px < C.x0) C.x0 = px; if (px > C.x1) C.x1 = px; if (py < C.y0) C.y0 = py; if (py > C.y1) C.y1 = py;
          for (const q of [p - 1, p + 1, p - w, p + w]) if (q >= 0 && q < N && Math.abs((q % w) - px) <= 1 && light[q] && lab[q] < 0) { lab[q] = 1; st.push(q); } }
        const bw = C.x1 - C.x0 + 1, bh = C.y1 - C.y0 + 1, cx = (C.x0 + C.x1) / 2, cy = (C.y0 + C.y1) / 2, fill = C.n / (bw * bh);
        if (bw < S * 0.06 || bw > S * 0.3 || bh / bw < 0.75 || bh / bw > 1.33 || fill < 0.3 || fill > 0.92 || cy < ey + S * 0.04 || cy > h * 0.95 || Math.abs(cx - mx) > S * 0.1) continue;
        const d = Math.abs(cx - mx) + Math.abs(cy - (ey + S * 0.22)) * 0.5; if (d < bd) { bd = d; best = C; } }
      const pc = (v) => Math.round(v * 10000 / S) / 100, R = (v) => Math.round(v * 100) / 100;
      const found = best && [pc(best.x0 + ox), pc(best.y0 + oy), pc(best.x1 - best.x0 + 1), pc(best.y1 - best.y0 + 1)]; // the inner disc: the logo goes inside the badge's ring
      // the badge already shows the RankMeTop logo (yellow disc, black arrow): leave it as drawn
      const hasLogo = (q) => { let dk = 0, ye = 0, n = 0; const x0 = (q[0] - q[2] * 0.15) / 100 * S - ox, y0 = (q[1] - q[3] * 0.15) / 100 * S - oy, x1 = (q[0] + q[2] * 1.15) / 100 * S - ox, y1 = (q[1] + q[3] * 1.15) / 100 * S - oy;
        for (let y = Math.max(0, Math.round(y0)); y <= Math.min(h - 1, Math.round(y1)); y++) for (let xx = Math.max(0, Math.round(x0)); xx <= Math.min(w - 1, Math.round(x1)); xx++) { const i = (y * w + xx) * 4; n++;
          if (D[i] * 0.3 + D[i + 1] * 0.59 + D[i + 2] * 0.11 < 60) dk++; else if (D[i] > 200 && D[i + 1] > 150 && D[i + 2] < 90) ye++; }
        return n > 4 && dk / n > 0.05 && ye / n > 0.12; };
      if (!E && !hint) return null; // no eyes to place it by: leave the picture as it is (a guess could land on the hair)
      // with eyes the badge is where it is on every look: a little left of their middle, 1.6 eye-gaps below, 1.4 gaps wide
      const ax = E ? E[0][0] + E[0][2] / 2 : 0, bx = E ? E[1][0] + E[1][2] / 2 : 0, eyc = E ? (E[0][1] + E[0][3] / 2 + E[1][1] + E[1][3] / 2) / 2 : 0, d = hint ? hint.d : bx - ax;
      const px = hint ? hint.c[0] : (ax + bx) / 2 - 0.18 * d, py = hint ? hint.c[1] : eyc + 1.62 * d, ps = 1.38 * d;
      const guess = [R(px - ps * 0.39), R(py - ps * 0.39), R(ps * 0.78), R(ps * 0.78)];
      // the logo is drawn in the picture: remember where and its yellow, so "RankMeTop logo on Ranky" off can cover the arrow
      const yellowAt = (cx, cy, r) => { let rr = 0, gg = 0, bb = 0, n = 0;
        for (let y = Math.round((cy - r) / 100 * S - oy); y <= Math.round((cy + r) / 100 * S - oy); y++) for (let xx = Math.round((cx - r) / 100 * S - ox); xx <= Math.round((cx + r) / 100 * S - ox); xx++) {
          if (y < 0 || y >= h || xx < 0 || xx >= w) continue; const i = (y * w + xx) * 4; if (D[i] > 200 && D[i + 1] > 150 && D[i + 2] < 90) { rr += D[i]; gg += D[i + 1]; bb += D[i + 2]; n++; } }
        return n ? "rgb(" + [rr, gg, bb].map((v) => Math.round(v / n)).join(",") + ")" : "#f6c21c"; };
      // the badge = the yellow pixels near where it should be; its middle is their centre, the cover just spans the black arrow
      const toPx = (v, o) => v / 100 * S - o, gx = toPx(px, ox), gy = toPx(py, oy), win = (hint ? 1.1 : 0.6) * d / 100 * S;
      let sx = 0, sy = 0, sn = 0;
      for (let y = Math.max(0, Math.round(gy - win)); y <= Math.min(h - 1, Math.round(gy + win)); y++) for (let xx = Math.max(0, Math.round(gx - win)); xx <= Math.min(w - 1, Math.round(gx + win)); xx++) {
        if ((xx - gx) ** 2 + (y - gy) ** 2 > win * win) continue; const i = (y * w + xx) * 4; if (D[i] > 200 && D[i + 1] > 150 && D[i + 2] < 90) { sx += xx; sy += y; sn++; } }
      let spot = null;
      const cxq = sn ? (sx / sn + ox) / S * 100 : 0, cyq = sn ? (sy / sn + oy) / S * 100 : 0;
      if (sn > 12 && hasLogo([R(cxq - ps * 0.39), R(cyq - ps * 0.39), R(ps * 0.78), R(ps * 0.78)])) {
        const cxp = sx / sn, cyp = sy / sn, inner = Math.sqrt(sn / Math.PI) * 0.8; let far = 0, dn = 0;
        for (let y = Math.max(0, Math.round(cyp - inner)); y <= Math.min(h - 1, Math.round(cyp + inner)); y++) for (let xx = Math.max(0, Math.round(cxp - inner)); xx <= Math.min(w - 1, Math.round(cxp + inner)); xx++) {
          const dd = Math.hypot(xx - cxp, y - cyp); if (dd > inner) continue; const i = (y * w + xx) * 4; if (D[i] * 0.3 + D[i + 1] * 0.59 + D[i + 2] * 0.11 < 70) { dn++; if (dd > far) far = dd; } }
        if (dn > 3) spot = [(cxp + ox) / S * 100, (cyp + oy) / S * 100, (Math.min(far, inner) + 1.2) / S * 100];
      }
      if (spot) { const cx = R(spot[0]), cy = R(spot[1]), r = R(spot[2]); return { logo: [cx, cy, r], fill: yellowAt(cx, cy, r * 0.9), d: R(d) }; }
      if (hint) return null;
      if (hasLogo(guess)) return null; // a logo is already drawn there: no second badge
      if (found && Math.hypot(found[0] + found[2] / 2 - px, found[1] + found[3] / 2 - py) < 0.3 * d && found[2] > ps * 0.6 && found[2] < ps * 1.05) return found;
      return guess;
    } catch { return null; }
  }
  // Looks cut from one sheet share their size and place, so a look whose eyes weren't found can use a neighbour's eye spots,
  // but only when this picture really has bright eyes on a dark visor there (a mask over one eye fails the check).
  async function eyesAt(src, from) {
    try {
      const img = new Image(); img.src = src; await img.decode();
      const W = img.naturalWidth || 512, H = img.naturalHeight || 512; if (W !== H) return null;
      const c = document.createElement("canvas"); c.width = c.height = 256; const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(img, 0, 0, 256, 256);
      const D = x.getImageData(0, 0, 256, 256).data, at = (X, Y) => { X = Math.max(0, Math.min(255, Math.round(X))); Y = Math.max(0, Math.min(255, Math.round(Y))); const i = (Y * 256 + X) * 4; return [D[i], D[i + 1], D[i + 2], D[i + 3]]; };
      const lum = (p) => p[0] * 0.3 + p[1] * 0.59 + p[2] * 0.11; let lr = 0, lg = 0, lb = 0, ln = 0, cr = 0, cg = 0, cb = 0, cn = 0;
      let bestS = -1, bestO = null;
      for (let oy = -6; oy <= 6; oy += 1.5) for (let ox = -6; ox <= 6; ox += 1.5) { let sc = 0, ok = true;
        for (const q of from) { const k = 2.56, x0 = (q[0] + ox) * k, y0 = (q[1] + oy) * k, w = q[2] * k, h = q[3] * k; let br = 0, n = 0, dk = 0, rn = 0;
          for (let Y = y0 + h * 0.3; Y <= y0 + h * 0.7; Y++) for (let X = x0 + w * 0.3; X <= x0 + w * 0.7; X++) { n++; if (lum(at(X, Y)) > 130) br++; }
          for (let Y = y0 - h * 0.5; Y <= y0 + h * 1.5; Y += 2) for (let X = x0 - w * 0.5; X <= x0 + w * 1.5; X += 2) { if (X >= x0 && X <= x0 + w && Y >= y0 && Y <= y0 + h) continue; const p = at(X, Y); rn++; if (p[3] > 200 && lum(p) < 70) dk++; }
          if (!n || br / n < 0.5 || !rn || dk / rn < 0.5) { ok = false; break; } sc += br / n + dk / rn; }
        if (ok && sc > bestS) { bestS = sc; bestO = [ox, oy]; } }
      if (!bestO) return null;
      from = from.map((q) => [q[0] + bestO[0], q[1] + bestO[1], q[2], q[3]]);
      for (const q of from) { const k = 2.56, x0 = q[0] * k, y0 = q[1] * k, w = q[2] * k, h = q[3] * k; let br = 0, n = 0, dk = 0, rn = 0;
        for (let Y = y0 + h * 0.3; Y <= y0 + h * 0.7; Y++) for (let X = x0 + w * 0.3; X <= x0 + w * 0.7; X++) { const p = at(X, Y); n++; if (lum(p) > 130) { br++; cr += p[0]; cg += p[1]; cb += p[2]; cn++; } }
        for (let Y = y0 - h * 0.5; Y <= y0 + h * 1.5; Y++) for (let X = x0 - w * 0.5; X <= x0 + w * 1.5; X++) { if (X >= x0 && X <= x0 + w && Y >= y0 && Y <= y0 + h) continue; const p = at(X, Y); rn++; if (p[3] > 200 && lum(p) < 70) { dk++; lr += p[0]; lg += p[1]; lb += p[2]; ln++; } }
        if (!n || br / n < 0.5 || !rn || dk / rn < 0.5) return null; }
      const cv2 = document.createElement("canvas"), cx = cv2.getContext("2d");
      const e = from.map((q) => { const sx = q[0] / 100 * W, sy = q[1] / 100 * H, sw = q[2] / 100 * W, sh = q[3] / 100 * H; cv2.width = Math.max(1, Math.round(sw)); cv2.height = Math.max(1, Math.round(sh)); cx.clearRect(0, 0, cv2.width, cv2.height); cx.drawImage(img, sx, sy, sw, sh, 0, 0, cv2.width, cv2.height); return [q[0], q[1], q[2], q[3], cv2.toDataURL("image/webp", 0.9)]; });
      const rgb = (r, g, b, n) => "rgb(" + [r, g, b].map((v) => Math.round(v / n)).join(",") + ")";
      return { lid: rgb(lr, lg, lb, ln), c: rgb(cr, cg, cb, cn), s: 1.5, e, borrowed: true };
    } catch { return null; }
  }
  // The aura layer has holes where the body sits; when the aura flickers bigger they slide out from behind the body and the
  // page shows through as jagged lines. Spread the aura colour inward behind the body (body area only) to close them.
  async function fillAura(aura, body) {
    try {
      const load = async (s) => { const im = new Image(); im.src = s; await im.decode(); const c = document.createElement("canvas"); c.width = c.height = 512; const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(im, 0, 0, 512, 512); return { c, x, d: x.getImageData(0, 0, 512, 512) }; };
      const A = await load(aura), B = await load(body), a = A.d.data, b = B.d.data, W = 512;
      let edge = [];
      for (let i = 0; i < W * W; i++) if (a[i * 4 + 3] > 40) edge.push(i);
      for (let pass = 0; pass < 48 && edge.length; pass++) {
        const next = [];
        for (const i of edge) {
          const x = i % W, y = (i / W) | 0;
          for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < W - 1 ? i + W : -1]) {
            if (j < 0 || b[j * 4 + 3] < 20 || a[j * 4 + 3] >= a[i * 4 + 3] * 0.9) continue;
            for (let k = 0; k < 3; k++) a[j * 4 + k] = a[i * 4 + k];
            a[j * 4 + 3] = Math.max(a[j * 4 + 3], Math.round(a[i * 4 + 3] * 0.97)); next.push(j);
          }
        }
        edge = next;
      }
      A.x.putImageData(A.d, 0, 0); return A.c.toDataURL("image/webp", 0.92);
    } catch (e) { return aura; }
  }
  async function smallOf(src, px = 320, q = 0.82) {
    try { const img = new Image(); img.src = src; await img.decode(); const c = document.createElement("canvas"); c.width = c.height = px; const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(img, 0, 0, px, px); return c.toDataURL("image/webp", q); } catch { return ""; } }
  async function toneOf(src) {
    try { const img = new Image(); img.src = src; await img.decode(); const c = document.createElement("canvas"); c.width = c.height = 64; const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(img, 0, 0, 64, 64);
      const D = x.getImageData(0, 0, 64, 64).data; let r = 0, g = 0, b = 0, n = 0;
      for (let i = 0; i < D.length; i += 4) if (D[i + 3] > 60 && Math.max(D[i], D[i + 1], D[i + 2]) - Math.min(D[i], D[i + 1], D[i + 2]) > 60) { r += D[i]; g += D[i + 1]; b += D[i + 2]; n++; }
      if (n <= 20) return "#fac724"; const av = [r / n, g / n, b / n], lo = Math.min(...av), hi = Math.max(...av); // vivid: full brightness and strong colour, same hue
      return "rgb(" + av.map((v) => Math.round(hi - lo < 1 ? 230 : 60 + (v - lo) / (hi - lo) * 195)).join(",") + ")"; } catch { return "#fac724"; } }
  async function sliceSheet(src) {
    const img = new Image(); img.src = src; await img.decode();
    const W0 = img.naturalWidth, H0 = img.naturalHeight, sc = Math.min(1, 1000 / W0), w = Math.max(1, Math.round(W0 * sc)), h = Math.max(1, Math.round(H0 * sc));
    const cv = (cw, ch) => { const c = document.createElement("canvas"); c.width = cw; c.height = ch; return c; };
    const lo = cv(w, h), lx = lo.getContext("2d", { willReadFrequently: true }); lx.drawImage(img, 0, 0, w, h);
    const D = lx.getImageData(0, 0, w, h).data;
    // the background colour: the median of the outer edge
    const edge = []; for (let x = 0; x < w; x++) edge.push((x) * 4, ((h - 1) * w + x) * 4); for (let y = 0; y < h; y++) edge.push((y * w) * 4, (y * w + w - 1) * 4);
    const med = (k) => edge.map((i) => D[i + k]).sort((a, b) => a - b)[edge.length >> 1], bg = [med(0), med(1), med(2)], lightPaper = Math.min(...bg) > 200;
    const ck = bg.indexOf(Math.max(...bg)), ckO = [0, 1, 2].filter((j) => j !== ck), ckBg = bg[ck] - Math.max(bg[ckO[0]], bg[ckO[1]]), chroma = !lightPaper && ckBg > 80;
    const keyA = (A, i) => Math.max(0, Math.min(1, 1 - (A[i + ck] - Math.max(A[i + ckO[0]], A[i + ckO[1]]) - ckBg * 0.08) / (ckBg * 0.72))); // green-screen key: only how much greener than its red and blue counts, so solid colours stay solid
    const unmix = (A, i, al) => { if (al < 0.98) for (let k = 0; k < 3; k++) A[i + k] = Math.max(0, Math.min(255, Math.round((A[i + k] - (1 - al) * bg[k]) / al))); }; // its own colour, the screen taken out
    const despill = (A, i) => { const m = Math.max(A[i + ckO[0]], A[i + ckO[1]]); if (A[i + ck] > m) A[i + ck] = m; }; // light paper: white art and white glow look alike, so lighter = paper; a coloured (green) background separates them fully
    const dist = (A, i) => Math.max(Math.abs(A[i] - bg[0]), Math.abs(A[i + 1] - bg[1]), Math.abs(A[i + 2] - bg[2]));
    // white hair or clouds on a cream sheet: close in colour, but white has no yellow tint (blue minus red higher than the background's)
    const tint = bg[2] - bg[0], isWhite = (A, i) => Math.min(A[i], A[i + 1], A[i + 2]) >= 225 && (A[i + 2] - A[i]) - tint >= 7 && tint <= -4;
    const fg = new Uint8Array(w * h); for (let p = 0; p < w * h; p++) fg[p] = dist(D, p * 4) > 38 || isWhite(D, p * 4) ? 1 : 0;
    // frame and divider lines: long straight runs no character has
    const clearRuns = (horiz) => { const L = horiz ? w : h, M = horiz ? h : w, min = L * 0.22;
      for (let a = 0; a < M; a++) { let run = 0; for (let b = 0; b <= L; b++) { const p = b < L ? (horiz ? a * w + b : b * w + a) : -1; if (p >= 0 && fg[p]) run++; else { if (run > min) { let side = 0, all = 0; for (let k = b - run; k < b; k += 2) for (const o of [-4, 4]) { const A = a + o; if (A < 0 || A >= M) continue; all++; if (fg[horiz ? A * w + k : k * w + A]) side++; }
            if (!all || side / all < 0.4) for (let k = b - run; k < b; k++) fg[horiz ? a * w + k : k * w + a] = 0; } run = 0; } } } };
    clearRuns(true); clearRuns(false);
    // pieces: 8-connected
    const lab = new Int32Array(w * h).fill(-1), comps = [], st = [];
    for (let p0 = 0; p0 < w * h; p0++) { if (!fg[p0] || lab[p0] >= 0) continue;
      const c = { id: comps.length, x0: w, y0: h, x1: 0, y1: 0, n: 0, wn: 0 }; lab[p0] = c.id; st.push(p0);
      while (st.length) { const p = st.pop(), x = p % w, y = (p / w) | 0; c.n++; if (isWhite(D, p * 4)) c.wn++; if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const q = Y * w + X; if (fg[q] && lab[q] < 0) { lab[q] = c.id; st.push(q); } } }
      comps.push(c); }
    // characters: tall pieces with real substance; the rest (sparkles, floating bits) join the character they sit beside,
    // but never one they sit under (that's a name label)
    // (a mostly white piece is a name or title box, not a look)
    let big = comps.filter((c) => c.y1 - c.y0 >= h * 0.12 && c.n >= w * h * 0.002 && c.x1 - c.x0 >= (c.y1 - c.y0) * 0.3 && c.wn < c.n * 0.6).map((c) => ({ x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1, top: c.y0, cx0: 0, cx1: w - 1, parts: [c.id] }));
    if (!big.length) return [];
    // two (or more) characters touching through their glow: cut at the emptiest column between them
    const colCount = (b, x) => { let n = 0; for (let y = b.y0; y <= b.y1; y++) { const l = lab[y * w + x]; if (l >= 0 && b.parts.includes(l)) n++; } return n; };
    // the cuts go in the deepest valleys of the column profile (the dimmer glow between two characters), far enough apart
    const medW = [...big.map((b) => b.x1 - b.x0)].sort((p, q) => p - q)[big.length >> 1] || w;
    for (let i = 0; i < big.length; i++) {
      const b = big[i], H = b.y1 - b.y0, W = b.x1 - b.x0, one = Math.min(H * 1.05, medW * 1.1); if (W <= one * 1.55) continue; // wider than one look: two (or more) glued by hair or glow
      const want = Math.max(1, Math.round(W / one) - 1), prof = [];
      for (let x = b.x0; x <= b.x1; x++) prof.push(colCount(b, x));
      const sm = prof.map((_, k) => { let t = 0, n = 0; for (let j = k - 3; j <= k + 3; j++) if (j >= 0 && j < prof.length) { t += prof[j]; n++; } return t / n; });
      const minGap = one * 0.6, cands = [];
      for (let k = 1; k < sm.length - 1; k++) if (sm[k] <= sm[k - 1] && sm[k] <= sm[k + 1] && k > minGap * 0.8 && sm.length - k > minGap * 0.8) cands.push(k);
      cands.sort((p, q) => sm[p] - sm[q]);
      const cuts = []; for (const k of cands) { if (cuts.length >= want) break; if (cuts.every((c) => Math.abs(c - k) >= minGap)) cuts.push(k); }
      if (!cuts.length) continue;
      cuts.sort((p, q) => p - q);
      const xs = [b.x0 - 1, ...cuts.map((k) => b.x0 + k), b.x1], pieces = [];
      for (let j = 0; j < xs.length - 1; j++) pieces.push({ ...b, x0: xs[j] + 1, x1: xs[j + 1], cx0: xs[j] + 1, cx1: xs[j + 1], parts: [...b.parts] });
      big.splice(i, 1, ...pieces); i += pieces.length - 1;
    }
    // one character in two pieces (a scarf, a half mask): side by side, close, and together still one character wide
    big.sort((a, c) => a.x0 - c.x0);
    for (let changed = true; changed;) { changed = false;
      for (let i = 0; i < big.length && !changed; i++) for (let j = 0; j < big.length && !changed; j++) { if (i === j) continue;
        const a = big[i], c = big[j], sameRow = Math.abs((a.y0 + a.y1) - (c.y0 + c.y1)) / 2 < h * 0.12, gap = c.x0 - a.x1, H = Math.max(a.y1 - a.y0, c.y1 - c.y0), wd = Math.max(a.x1, c.x1) - Math.min(a.x0, c.x0);
        if (sameRow && gap >= -2 && gap < w * 0.02 && wd < H * 1.25 && a.cx1 === w - 1 && c.cx0 === 0) {
          big.splice(Math.max(i, j), 1); big.splice(Math.min(i, j), 1, { x0: Math.min(a.x0, c.x0), y0: Math.min(a.y0, c.y0), x1: Math.max(a.x1, c.x1), y1: Math.max(a.y1, c.y1), top: Math.min(a.top, c.top), cx0: 0, cx1: w - 1, parts: a.parts.concat(c.parts) }); changed = true; } } }
    const bodyX = (b) => { let t = 0, n = 0; for (let y = Math.round(b.y1 - (b.y1 - b.y0) * 0.3); y <= b.y1; y++) for (let x = Math.max(b.x0, b.cx0); x <= Math.min(b.x1, b.cx1); x++) { const l = lab[y * w + x]; if (l >= 0 && b.parts.includes(l)) { t += x; n++; } } return n ? t / n : (b.x0 + b.x1) / 2; };
    const byRow = []; for (const b of big) { const m = (b.y0 + b.y1) / 2, r = byRow.find((R) => Math.abs(R.m - m) < h * 0.12); if (r) r.items.push(b); else byRow.push({ m, items: [b] }); }
    for (const r of byRow) { r.items.sort((a, c) => bodyX(a) - bodyX(c)); const cx = r.items.map(bodyX);
      for (let i = 0; i + 1 < r.items.length; i++) { const a = r.items[i], c = r.items[i + 1]; if (a.x1 < c.x0 - 2) continue;
        const parts = [...new Set(a.parts.concat(c.parts))], half = Math.round((cx[i] + cx[i + 1]) / 2), y0 = Math.min(a.y0, c.y0), y1 = Math.max(a.y1, c.y1), prof = [];
        for (let x = Math.round(cx[i]); x <= Math.round(cx[i + 1]); x++) { let n = 0; for (let y = y0; y <= y1; y++) { const p = y * w + x, l = lab[p]; if (l >= 0 && parts.includes(l) && dist(D, p * 4) > 110) n++; } prof.push(n); }
        let mid = half, low = Infinity; prof.forEach((_, j) => { let t = 0, k = 0; for (let q = j - 2; q <= j + 2; q++) if (q >= 0 && q < prof.length) { t += prof[q]; k++; } const x = Math.round(cx[i]) + j, v = t / k + Math.abs(x - half) * 0.02; if (j > prof.length * 0.15 && j < prof.length * 0.85 && v < low) { low = v; mid = x; } });
        a.parts = parts; c.parts = [...parts]; a.cx1 = Math.min(a.cx1, mid); c.cx0 = Math.max(c.cx0, mid + 1); a.x1 = Math.min(Math.max(a.x1, mid), mid); c.x0 = Math.max(Math.min(c.x0, mid + 1), mid + 1);
        // each keeps its own height
        for (const b of [a, c]) { let y0 = h, y1 = 0; for (let y = 0; y < h; y++) for (let x = b.cx0; x <= Math.min(b.cx1, w - 1); x++) { const l = lab[y * w + x]; if (l >= 0 && b.parts.includes(l)) { if (y < y0) y0 = y; if (y > y1) y1 = y; } } if (y1 >= y0) { b.y0 = Math.max(y0, Math.round(r.m - h * 0.3)); b.y1 = Math.min(y1, Math.round(r.m + h * 0.3)); } } } }
    const owner = new Int32Array(comps.length).fill(-1); big.forEach((b, i) => b.parts.forEach((p) => { if (owner[p] < 0) owner[p] = i; }));
    const isMine = (b, l, x) => l >= 0 && b.parts.includes(l) && x >= b.cx0 && x <= b.cx1;
    for (const c of comps) { if (owner[c.id] >= 0 || (c.y1 - c.y0 >= h * 0.12 && c.x1 - c.x0 >= (c.y1 - c.y0) * 0.3)) continue;
      const cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2; let best = -1, bd = Infinity;
      big.forEach((b, i) => { const bh = b.y1 - b.y0, pad = Math.max(b.x1 - b.x0, bh) * 0.15; if (cy > b.y1 - bh * 0.08 || cx < b.x0 - pad || cx > b.x1 + pad || cy < b.top - bh * 0.06) return; const d = Math.hypot(cx - (b.x0 + b.x1) / 2, cy - (b.y0 + b.y1) / 2); if (d < bd) { bd = d; best = i; } });
      if (best >= 0) { const b = big[best]; b.parts.push(c.id); b.x0 = Math.min(b.x0, c.x0); b.y0 = Math.min(b.y0, c.y0); b.x1 = Math.max(b.x1, c.x1); b.y1 = Math.max(b.y1, c.y1); } }
    // order: rows (by the middle of each piece), then left to right
    const rows = []; for (const b of [...big].sort((a, c) => (a.y0 + a.y1) - (c.y0 + c.y1))) { const m = (b.y0 + b.y1) / 2, r = rows.find((R) => Math.abs(R.m - m) < h * 0.12); if (r) r.items.push(b); else rows.push({ m, items: [b] }); }
    const order = rows.flatMap((r) => r.items.sort((a, c) => a.x0 - c.x0));
    const full = cv(W0, H0).getContext("2d", { willReadFrequently: true }); full.drawImage(img, 0, 0);
    const out = [], made = [];
    for (const b of order) {
      // inside = the character's pieces plus everything they enclose (the white body), found by filling the outside
      const pad = 8, bx0 = Math.max(0, b.x0 - pad), by0 = Math.max(0, b.y0 - pad), bx1 = Math.min(w - 1, b.x1 + pad), by1 = Math.min(h - 1, b.y1 + pad), bw = bx1 - bx0 + 1, bh = by1 - by0 + 1;
      const mine = new Uint8Array(bw * bh); for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const l = lab[(by0 + y) * w + bx0 + x]; if (isMine(b, l, bx0 + x)) mine[y * bw + x] = 1; }
      // a loose piece that touches a cut line is a neighbour's hair or glow sliced off: dropped (floating bits elsewhere stay)
      { const seen = new Int32Array(bw * bh).fill(-1), isl = [], stk = [];
        for (let p0 = 0; p0 < bw * bh; p0++) { if (!mine[p0] || seen[p0] >= 0) continue; const I = { n: 0, cut: false }; seen[p0] = isl.length; stk.push(p0);
          while (stk.length) { const p = stk.pop(), x = p % bw, y = (p / bw) | 0, gx = bx0 + x; I.n++; if ((b.cx0 > 0 && gx <= b.cx0 + 1) || (b.cx1 < w - 1 && gx >= b.cx1 - 1)) I.cut = true;
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= bw || Y >= bh) continue; const q2 = Y * bw + X; if (mine[q2] && seen[q2] < 0) { seen[q2] = isl.length; stk.push(q2); } } }
          isl.push(I); }
        const top = isl.reduce((m, I, i) => (I.n > isl[m].n ? i : m), 0);
        for (let p = 0; p < bw * bh; p++) if (mine[p] && seen[p] !== top && isl[seen[p]].cut) mine[p] = 0; }
      { const strong = new Uint8Array(bw * bh); for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const p = y * bw + x; if (mine[p] && dist(D, ((by0 + y) * w + bx0 + x) * 4) > 110) strong[p] = 1; }
        const seen = new Int32Array(bw * bh).fill(-1), isl = [], stk = [];
        for (let p0 = 0; p0 < bw * bh; p0++) { if (!strong[p0] || seen[p0] >= 0) continue; const I = { n: 0, cut: false, x0: bw, y0: bh, x1: 0, y1: 0 }; seen[p0] = isl.length; stk.push(p0);
          while (stk.length) { const p = stk.pop(), x = p % bw, y = (p / bw) | 0, gx = bx0 + x; I.n++; if (x < I.x0) I.x0 = x; if (x > I.x1) I.x1 = x; if (y < I.y0) I.y0 = y; if (y > I.y1) I.y1 = y;
            if ((b.cx0 > 0 && gx <= b.cx0 + 1) || (b.cx1 < w - 1 && gx >= b.cx1 - 1)) I.cut = true;
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= bw || Y >= bh) continue; const q2 = Y * bw + X; if (strong[q2] && seen[q2] < 0) { seen[q2] = isl.length; stk.push(q2); } } }
          isl.push(I); }
        if (isl.length) { const top = isl.reduce((m, I, i) => (I.n > isl[m].n ? i : m), 0);
          isl.forEach((I, i) => { if (i === top || !I.cut) return; const m = 3;
            for (let y = Math.max(0, I.y0 - m); y <= Math.min(bh - 1, I.y1 + m); y++) for (let x = Math.max(0, I.x0 - m); x <= Math.min(bw - 1, I.x1 + m); x++) { const p = y * bw + x; if (seen[p] !== top) mine[p] = 0; } }); } }
      const outside = new Uint8Array(bw * bh); const q = []; for (let x = 0; x < bw; x++) q.push(x, (bh - 1) * bw + x); for (let y = 0; y < bh; y++) q.push(y * bw, y * bw + bw - 1);
      while (q.length) { const p = q.pop(); if (outside[p] || mine[p]) continue; outside[p] = 1; const x = p % bw, y = (p / bw) | 0; if (x > 0) q.push(p - 1); if (x < bw - 1) q.push(p + 1); if (y > 0) q.push(p - bw); if (y < bh - 1) q.push(p + bw); }
      // near = within a few pixels of the character (its soft glow); anything further (a neighbour's glow) is dropped
      const other = new Uint8Array(bw * bh); for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const l = lab[(by0 + y) * w + bx0 + x]; if (l >= 0 && !mine[y * bw + x]) other[y * bw + x] = 1; }
      const dm = new Float32Array(bw * bh).fill(1e9); for (let p2 = 0; p2 < bw * bh; p2++) if (mine[p2]) dm[p2] = 0;
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const p2 = y * bw + x; if (x) dm[p2] = Math.min(dm[p2], dm[p2 - 1] + 1); if (y) dm[p2] = Math.min(dm[p2], dm[p2 - bw] + 1); if (x && y) dm[p2] = Math.min(dm[p2], dm[p2 - bw - 1] + 1.41); if (y && x < bw - 1) dm[p2] = Math.min(dm[p2], dm[p2 - bw + 1] + 1.41); }
      for (let y = bh - 1; y >= 0; y--) for (let x = bw - 1; x >= 0; x--) { const p2 = y * bw + x; if (x < bw - 1) dm[p2] = Math.min(dm[p2], dm[p2 + 1] + 1); if (y < bh - 1) dm[p2] = Math.min(dm[p2], dm[p2 + bw] + 1); if (x < bw - 1 && y < bh - 1) dm[p2] = Math.min(dm[p2], dm[p2 + bw + 1] + 1.41); if (y < bh - 1 && x) dm[p2] = Math.min(dm[p2], dm[p2 + bw - 1] + 1.41); }
      const fade = (m2) => Math.max(0, Math.min(1, (14 - dm[m2]) / 10)); // full up to 4 px from the glow's strong part, gone by 14
      // reach = can be got to from the edge without crossing an outline (strong colour, dark or white): the aura and glow.
      // Everything the outline encloses is the solid character.
      const strongLo = (p2) => { const i = ((by0 + ((p2 / bw) | 0)) * w + bx0 + (p2 % bw)) * 4; return D[i] * 0.3 + D[i + 1] * 0.59 + D[i + 2] * 0.11 < 190 || dist(D, i) > 110; }; // any drawn line (a light grey outline too): the robot's white shell is fenced in, not paper
      const wall = new Uint8Array(bw * bh); for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const p2 = y * bw + x; if (!mine[p2] || !strongLo(p2)) continue; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < bw && Y < bh && mine[Y * bw + X]) wall[Y * bw + X] = 1; } }
      const reach = new Uint8Array(bw * bh); { const q2 = []; for (let x = 0; x < bw; x++) q2.push(x, (bh - 1) * bw + x); for (let y = 0; y < bh; y++) q2.push(y * bw, y * bw + bw - 1);
        while (q2.length) { const p2 = q2.pop(); if (reach[p2] || wall[p2]) continue; reach[p2] = 1; const x = p2 % bw, y = (p2 / bw) | 0; if (x > 0) q2.push(p2 - 1); if (x < bw - 1) q2.push(p2 + 1); if (y > 0) q2.push(p2 - bw); if (y < bh - 1) q2.push(p2 + bw); } }
      const fx0 = Math.floor(bx0 / sc), fy0 = Math.floor(by0 / sc), fw = Math.min(W0 - fx0, Math.ceil(bw / sc)), fh = Math.min(H0 - fy0, Math.ceil(bh / sc));
      const id = full.getImageData(fx0, fy0, fw, fh), P = id.data, au = new ImageData(fw, fh), AU = au.data, en = new ImageData(fw, fh), EN = en.data;
      for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
        const lxp = Math.min(bw - 1, Math.floor(x * sc)), lyp = Math.min(bh - 1, Math.floor(y * sc)), m = lyp * bw + lxp, i = (y * fw + x) * 4;
        if (other[m]) { P[i + 3] = 0; continue; }
        if (!reach[m] && !chroma) { EN[i + 3] = 255; continue; } // a green screen keys cleanly everywhere, fenced in or not // inside the outline: solid (checked against the shared robot below)
        let a0 = 0; for (let k = 0; k < 3; k++) { const c = P[i + k], b = bg[k]; a0 = Math.max(a0, c < b ? (b - c) / Math.max(1, b) : lightPaper ? 0 : (c - b) / Math.max(1, 255 - b)); } // lighter than the paper = paper (a white glow on cream cannot be told from it)
        const al = (chroma ? keyA(P, i) : Math.max(0, Math.min(1, (a0 - 0.08) / 0.92))) * fade(m); // 0.08: the paper's own texture stays clear
        if (al < 0.02) { P[i + 3] = 0; continue; }
        if (chroma) { unmix(P, i, al / Math.max(1e-3, fade(m))); despill(P, i); if (al >= 0.92) { P[i + 3] = Math.round(al * 255); continue; } for (let k = 0; k < 3; k++) AU[i + k] = P[i + k]; AU[i + 3] = Math.round(al * 255); P[i + 3] = 0; continue; }
        const un = (k) => (P[i + k] >= bg[k] && lightPaper ? P[i + k] : Math.max(0, Math.round(bg[k] + (P[i + k] - bg[k]) / al))); // its colour without the sheet's cream mixed in
        if (al >= 0.92) { for (let k = 0; k < 3; k++) P[i + k] = un(k); P[i + 3] = Math.round(al * 255); continue; }
        for (let k = 0; k < 3; k++) AU[i + k] = un(k); AU[i + 3] = Math.round(al * 255); P[i + 3] = 0;
      }
      const piece = cv(fw, fh); piece.getContext("2d").putImageData(id, 0, 0);
      const apiece = cv(fw, fh); apiece.getContext("2d").putImageData(au, 0, 0); const epiece = cv(fw, fh); epiece.getContext("2d").putImageData(en, 0, 0);
      { const A = id.data; let t = fh, bt = -1; for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) if (A[(y * fw + x) * 4 + 3] > 40 || AU[(y * fw + x) * 4 + 3] > 60) { if (y < t) t = y; bt = y; }
        if (bt < 0) continue; const th = bt - t + 1, tc = cv(fw, th), ta = cv(fw, th), te = cv(fw, th); tc.getContext("2d").drawImage(piece, 0, t, fw, th, 0, 0, fw, th); ta.getContext("2d").drawImage(apiece, 0, t, fw, th, 0, 0, fw, th); te.getContext("2d").drawImage(epiece, 0, t, fw, th, 0, 0, fw, th);
        made.push({ piece: tc, apiece: ta, epiece: te, fw, fh: th, bx: bodyX(b) / sc - fx0 }); }
    }
    const S = 512, K = Math.min(...made.map((m) => Math.min((S * 0.94) / fm(m), (S * 0.92) / m.fh)));
    function fm(m) { return 2 * Math.max(m.bx, m.fw - m.bx); }
    const lays = made.map((m) => { const at = [S / 2 - m.bx * K, S * 0.96 - m.fh * K, m.fw * K, m.fh * K], lay = (pc) => { const o = cv(S, S), ox = o.getContext("2d"); ox.imageSmoothingQuality = "high"; ox.drawImage(pc, ...at); return o; };
      return { body: lay(m.piece), aura: lay(m.apiece), en: lay(m.epiece).getContext("2d").getImageData(0, 0, S, S).data }; });
    // The shared robot: where most looks are solid (same mascot, same size, lined up). Anything fenced in outside it
    // (a pocket of pale glow between aura streaks) is aura: see-through by how far it is from the paper colour.
    if (lays.length >= 4 && !chroma) {
      const cnt = new Uint16Array(S * S); for (const L of lays) for (let p2 = 0; p2 < S * S; p2++) if (L.en[p2 * 4 + 3] > 127) cnt[p2]++;
      let core = new Uint8Array(S * S); for (let p2 = 0; p2 < S * S; p2++) core[p2] = cnt[p2] >= lays.length * 0.6 ? 1 : 0;
      for (let r = 0; r < 3; r++) { const c2 = core.slice(); for (let y = 1; y < S - 1; y++) for (let x = 1; x < S - 1; x++) { const p2 = y * S + x; if (!core[p2] && (core[p2 - 1] || core[p2 + 1] || core[p2 - S] || core[p2 + S])) c2[p2] = 1; } core = c2; } // + 3 px
      for (const L of lays) {
        const bx = L.body.getContext("2d"), B = bx.getImageData(0, 0, S, S), Bd = B.data, ax2 = L.aura.getContext("2d"), Au = ax2.getImageData(0, 0, S, S), Ad = Au.data;
        // fenced-in pockets outside the robot; one sitting inside solid colour (a highlight in the hair) is drawn art and stays
        const cand = new Int32Array(S * S).fill(-1), comps = []; const isC = (p2) => !core[p2] && L.en[p2 * 4 + 3] >= 128 && Bd[p2 * 4 + 3] >= 200;
        for (let p0 = 0; p0 < S * S; p0++) { if (cand[p0] >= 0 || !isC(p0)) continue; const id2 = comps.length, st = [p0]; let sc2 = 0, n2 = 0, pix = 0; cand[p0] = id2;
          while (st.length) { const p2 = st.pop(), x = p2 % S, y = (p2 / S) | 0; pix++;
            if (pix % 3 === 0) for (const [dx, dy] of [[5, 0], [-5, 0], [0, 5], [0, -5], [4, 4], [-4, 4], [4, -4], [-4, -4]]) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= S || Y >= S) { n2++; continue; } const q2 = Y * S + X; if (isC(q2)) continue; n2++; if (Bd[q2 * 4 + 3] >= 230 || core[q2]) sc2++; }
            for (const q2 of [p2 - 1, p2 + 1, p2 - S, p2 + S]) if (q2 >= 0 && q2 < S * S && Math.abs((q2 % S) - x) <= 1 && cand[q2] < 0 && isC(q2)) { cand[q2] = id2; st.push(q2); } }
          comps.push(n2 ? sc2 / n2 : 1); }
        for (let p2 = 0; p2 < S * S; p2++) { const i = p2 * 4; if (cand[p2] < 0 || comps[cand[p2]] >= 0.6) continue;
          let a0 = 0; for (let k = 0; k < 3; k++) a0 = Math.max(a0, Bd[i + k] < bg[k] ? (bg[k] - Bd[i + k]) / Math.max(1, bg[k]) : lightPaper ? 0 : (Bd[i + k] - bg[k]) / Math.max(1, 255 - bg[k]));
          const al = chroma ? keyA(Bd, i) : Math.max(0, Math.min(1, (a0 - 0.08) / 0.92)); if (al >= 0.92) continue;
          if (chroma) { unmix(Bd, i, al); despill(Bd, i); if (al >= 0.02) { for (let k = 0; k < 3; k++) Ad[i + k] = Bd[i + k]; Ad[i + 3] = Math.max(Ad[i + 3], Math.round(al * 255)); } Bd[i + 3] = 0; continue; }
          if (al >= 0.02) { for (let k = 0; k < 3; k++) Ad[i + k] = Bd[i + k] >= bg[k] && lightPaper ? Bd[i + k] : Math.max(0, Math.round(bg[k] + (Bd[i + k] - bg[k]) / al)); Ad[i + 3] = Math.max(Ad[i + 3], Math.round(al * 255)); }
          Bd[i + 3] = 0; }
        bx.putImageData(B, 0, 0); ax2.putImageData(Au, 0, 0); }
    }
    for (const L of lays) tidy(L, S, bg, lightPaper);
    const tail = findTail(lays, S);
    if (chroma) for (const L of lays) for (const c of [L.body, L.aura]) { const x = c.getContext("2d"), d = x.getImageData(0, 0, S, S); for (let i = 0; i < d.data.length; i += 4) if (d.data[i + 3] && keyA(d.data, i) < 0.999) despill(d.data, i); x.putImageData(d, 0, 0); }
    for (const L of lays) { const body = L.body, aura = L.aura, all = cv(S, S), ax = all.getContext("2d"); ax.drawImage(aura, 0, 0); ax.drawImage(body, 0, 0);
      const th = cv(256, 256); th.getContext("2d").drawImage(all, 0, 0, 256, 256); // the combined picture is only a thumbnail: Ranky draws the body and aura layers
      out.push({ src: th.toDataURL("image/webp", 0.9), body: body.toDataURL("image/webp", 0.95), aura: aura.toDataURL("image/webp", 0.9), tail: L.tail || null }); }
    return out;
  }
  // After the cut: small see-through holes inside the body (a white highlight in the hair, a white strip on the tail, both
  // the paper's colour) are filled with the paper white; loose specks and thin lines (label letters, frame lines) are dropped.
  function tidy(L, S, bg, lightPaper) {
    const bx = L.body.getContext("2d"), B = bx.getImageData(0, 0, S, S), Bd = B.data, ax = L.aura.getContext("2d"), A = ax.getImageData(0, 0, S, S), Ad = A.data, N = S * S;
    let sol = new Uint8Array(N); for (let p = 0; p < N; p++) sol[p] = Bd[p * 4 + 3] >= 160 ? 1 : 0;
    if (lightPaper) {
      const cl = sol.slice(); for (let y = 2; y < S - 2; y++) for (let x = 2; x < S - 2; x++) { const p = y * S + x; if (sol[p]) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) cl[p + dy * S + dx] = 1; } // close 2 px gaps
      const out = new Uint8Array(N), st = []; for (let x = 0; x < S; x++) st.push(x, N - S + x); for (let y = 0; y < S; y++) st.push(y * S, y * S + S - 1);
      while (st.length) { const p = st.pop(); if (out[p] || cl[p]) continue; out[p] = 1; const x = p % S; if (x > 0) st.push(p - 1); if (x < S - 1) st.push(p + 1); if (p >= S) st.push(p - S); if (p < N - S) st.push(p + S); }
      // a hole = not reachable from outside and not solid; filled only when small (a big one may be glow fenced in by aura streaks)
      const seen = new Uint8Array(N);
      for (let p0 = 0; p0 < N; p0++) { if (seen[p0] || out[p0] || sol[p0]) continue; const st2 = [p0], px = []; seen[p0] = 1;
        while (st2.length) { const p = st2.pop(); px.push(p); const x = p % S; for (const q of [x > 0 ? p - 1 : -1, x < S - 1 ? p + 1 : -1, p - S, p + S]) if (q >= 0 && q < N && !seen[q] && !out[q] && !sol[q]) { seen[q] = 1; st2.push(q); } }
        if (px.length > 700) continue;
        for (const p of px) { const i = p * 4, a = Bd[i + 3] / 255; for (let k = 0; k < 3; k++) Bd[i + k] = Math.round(Bd[i + k] * a + bg[k] * (1 - a)); Bd[i + 3] = 255; Ad[i + 3] = 0; sol[p] = 1; } }
    }
    // keep only what is joined to the character: specks under ~0.4% of it and thin lines go
    const vis = new Uint8Array(N); for (let p = 0; p < N; p++) vis[p] = Bd[p * 4 + 3] > 40 || Ad[p * 4 + 3] > 60 ? 1 : 0;
    const lab = new Int32Array(N).fill(-1), comp = [];
    for (let p0 = 0; p0 < N; p0++) { if (lab[p0] >= 0 || !vis[p0]) continue; const id = comp.length, st = [p0], px = []; lab[p0] = id; let x0 = S, x1 = 0, y0 = S, y1 = 0;
      while (st.length) { const p = st.pop(); px.push(p); const x = p % S, y = (p / S) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= S || Y >= S) continue; const q = Y * S + X; if (lab[q] < 0 && vis[q]) { lab[q] = id; st.push(q); } } }
      comp.push({ px, w: x1 - x0 + 1, h: y1 - y0 + 1 }); }
    const big = Math.max(1, ...comp.map((c) => c.px.length));
    for (const c of comp) if (c.px.length < big * 0.004 || (c.px.length < big * 0.05 && (c.h <= 4 || c.w <= 4))) for (const p of c.px) { Bd[p * 4 + 3] = 0; Ad[p * 4 + 3] = 0; }
    bx.putImageData(B, 0, 0); ax.putImageData(A, 0, 0);
  }
  // The tail: the same gold arrow sits in the same place in every look of a sheet (same mascot, lined up). Where most looks
  // are gold on the right is the tail; it is cut out of each look (kept near where it joins, so wagging opens no hole).
  function findTail(lays, S) {
    const n = lays.length; if (n < 4) return null;
    const N = S * S, cnt = new Uint16Array(N), datas = lays.map((L) => L.body.getContext("2d").getImageData(0, 0, S, S));
    for (const d of datas) { const A = d.data; for (let y = Math.round(S * 0.3); y < Math.round(S * 0.97); y++) for (let x = Math.round(S * 0.55); x < S; x++) { const i = (y * S + x) * 4, r = A[i], g = A[i + 1], b = A[i + 2];
      if (A[i + 3] > 200 && r > 140 && g > 80 && b < 120 && r - b > 80 && r >= g && r - g < 110) cnt[y * S + x]++; } }
    const on = new Uint8Array(N); for (let p = 0; p < N; p++) on[p] = cnt[p] >= n * 0.5 ? 1 : 0;
    const lab = new Int32Array(N).fill(-1); let best = null;
    for (let p0 = 0; p0 < N; p0++) { if (!on[p0] || lab[p0] >= 0) continue; const st = [p0], px = []; lab[p0] = 1;
      while (st.length) { const q = st.pop(); px.push(q); const x = q % S; for (const r of [x > 0 ? q - 1 : -1, x < S - 1 ? q + 1 : -1, q - S, q + S]) if (r >= 0 && r < N && on[r] && lab[r] < 0) { lab[r] = 1; st.push(r); } }
      if (!best || px.length > best.length) best = px; }
    if (!best || best.length < S * S * 0.002) return null;
    const m = new Uint8Array(N); for (const q of best) { const x = q % S, y = (q / S) | 0; for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < S && Y < S) m[Y * S + X] = 1; } }
    let x0 = S, x1 = 0, y0 = S, y1 = 0; for (let q = 0; q < N; q++) if (m[q]) { const x = q % S, y = (q / S) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    let sx = 0, sy = 0, sn = 0; for (const q of best) { const x = q % S; if (x <= x0 + (x1 - x0) * 0.15) { sx += x; sy += (q / S) | 0; sn++; } }
    const px = sx / sn, py = sy / sn, keep = S * 0.05, w = x1 - x0 + 1, h = y1 - y0 + 1, pc = (v) => Math.round(v / S * 10000) / 100;
    lays.forEach((L, li) => { const A = datas[li].data, t = new ImageData(w, h), T = t.data; let has = 0;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const q = y * S + x; if (!m[q]) continue; const i = q * 4, j = ((y - y0) * w + x - x0) * 4;
        for (let k = 0; k < 4; k++) T[j + k] = A[i + k]; if (A[i + 3] > 40) has++; if (Math.hypot(x - px, y - py) > keep) A[i + 3] = 0; }
      if (has < best.length * 0.5) { L.tail = null; return; } // this look's tail isn't there (covered or different): leave it still
      L.body.getContext("2d").putImageData(datas[li], 0, 0);
      const c = document.createElement("canvas"); c.width = w; c.height = h; c.getContext("2d").putImageData(t, 0, 0);
      L.tail = { src: c.toDataURL("image/webp", 0.92), box: [pc(x0), pc(y0), pc(w), pc(h)], piv: [pc(px), pc(py)] }; });
    return true;
  }
  // A sheet that lists its own looks: a "pcm-looks" note inside the PNG gives the grid (4 cells a row, each row one look:
  // the look, then the 3 poses its move plays) and each row's name, group and what its move does. No guessing where looks are.
  function sheetList(src) {
    try {
      if (!/^data:image\/png;base64,/.test(src)) return null;
      const bin = atob(src.slice(src.indexOf(",") + 1)), u32 = (i) => ((bin.charCodeAt(i) << 24) >>> 0) + (bin.charCodeAt(i + 1) << 16) + (bin.charCodeAt(i + 2) << 8) + bin.charCodeAt(i + 3);
      let p = 8, meta = null;
      while (p + 12 <= bin.length && !meta) { const n = u32(p), t = bin.slice(p + 4, p + 8); if (t === "IEND") break;
        if (t === "tEXt") { const d = bin.slice(p + 8, p + 8 + n), z = d.indexOf("\0"); if (d.slice(0, z) === "pcm-looks") meta = JSON.parse(d.slice(z + 1)); }
        p += 12 + n; }
      if (!meta || Math.round(meta.cols) !== 4 || !(meta.cell >= 64 && meta.cell <= 2048) || !Array.isArray(meta.looks)) return null;
      const looks = meta.looks.slice(0, 200).map((l) => ({ name: String(l.name || "").slice(0, 40), group: String(l.group || "").slice(0, 20), note: String(l.move || "").slice(0, 120), y: Math.round(Number(l.y)) })).filter((l) => l.y >= 0);
      return looks.length ? { cols: 4, cell: Math.round(meta.cell), looks, title: String(meta.title || "").replace(/\s*anime avatars\s*$/i, "").slice(0, 40) } : null;
    } catch (e) { return null; } }
  async function cutPoses(src, meta) {
    const img = new Image(); img.src = src; await img.decode();
    const S = 384, N = S * S, R = 3, c = document.createElement("canvas"); c.width = c.height = S;
    const x = c.getContext("2d", { willReadFrequently: true }); x.imageSmoothingQuality = "high";
    const out = [];
    for (const l of meta.looks) {
      if (!l.boxes && (l.y + meta.cell > img.naturalHeight || meta.cols * meta.cell > img.naturalWidth)) continue;
      const pics = [];
      for (let i = 0; i < meta.cols; i++) {
        x.clearRect(0, 0, S, S);
        if (l.boxes) { const [bx, by, bw, bh] = l.boxes[i], sd = Math.max(bw, bh), ox = bx - (sd - bw) / 2, oy = by - (sd - bh) / 2, z = S / sd, [cx, cy, cw, ch] = l.cells[i];
          x.fillStyle = "#00ff00"; x.fillRect(0, 0, S, S); x.save(); x.beginPath(); x.rect((cx - ox) * z, (cy - oy) * z, cw * z, ch * z); x.clip(); x.drawImage(img, ox, oy, sd, sd, 0, 0, S, S); x.restore(); } // only this figure's own cell: no slice of the neighbour
        else x.drawImage(img, i * meta.cell, l.y, meta.cell, meta.cell, 0, 0, S, S);
        const d = x.getImageData(0, 0, S, S), A = d.data, bg = new Uint8Array(N), nh = new Uint8Array(N), near = new Uint8Array(N);
        for (let q = 0; q < N; q++) { const p = q * 4; if (A[p + 1] > 200 && A[p + 1] - Math.max(A[p], A[p + 2]) > 170) bg[q] = 1; }
        // only pixels within 3 px of the screen are keyed (edges mixed with it); further in the picture stays solid, green hair too
        for (let y = 0; y < S; y++) for (let X = 0; X < S; X++) { let f = 0; for (let k = -R; k <= R && !f; k++) { const Z = X + k; if (Z >= 0 && Z < S && bg[y * S + Z]) f = 1; } nh[y * S + X] = f; }
        for (let y = 0; y < S; y++) for (let X = 0; X < S; X++) { let f = 0; for (let k = -R; k <= R && !f; k++) { const Z = y + k; if (Z >= 0 && Z < S && nh[Z * S + X]) f = 1; } near[y * S + X] = f; }
        for (let q = 0; q < N; q++) { const p = q * 4; if (bg[q]) { A[p + 3] = 0; continue; } if (!near[q]) continue;
          const r = A[p], g = A[p + 1], b = A[p + 2], al = Math.max(0, Math.min(1, 1 - (g - Math.max(r, b) - 20) / 180));
          if (al < 0.03) { A[p + 3] = 0; continue; }
          A[p] = Math.min(255, Math.round(r / al)); A[p + 2] = Math.min(255, Math.round(b / al));
          A[p + 1] = Math.min(Math.max(0, Math.round((g - (1 - al) * 255) / al)), Math.max(A[p], A[p + 2])); A[p + 3] = Math.round(al * 255); }
        x.putImageData(d, 0, 0); pics.push(c.toDataURL("image/webp", 0.85));
      }
      // the desktop Ranky gets a small copy of the look and its poses (the Tracker takes pictures up to 60,000 characters)
      let small = "", smallPoses = [];
      for (const [px, q] of [[200, 0.75], [160, 0.7], [128, 0.65]]) { small = await smallOf(pics[0], px, q); smallPoses = []; for (const s of pics.slice(1)) smallPoses.push(await smallOf(s, px, q));
        if (small.length + smallPoses.reduce((a, s) => a + s.length, 0) < 44000) break; }
      out.push({ src: pics[0], poses: pics.slice(1, 4), set: meta.title || "", name: l.name, group: l.group, note: l.note, mini: await smallOf(pics[0], 128, 0.7), small, smallPoses });
    }
    return out;
  }
  async function gridMeta(src, sheet) {
    const img = new Image(); img.src = src; await img.decode();
    const W = img.naturalWidth, H = img.naturalHeight, rows = sheet.names.length, k = Math.min(1, 1200 / Math.max(W, H)), w = Math.round(W * k), h = Math.round(H * k);
    const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(img, 0, 0, w, h);
    const A = x.getImageData(0, 0, w, h).data, fg = (X, Y) => { const p = (Y * w + X) * 4; return !(A[p + 1] > 160 && A[p + 1] - Math.max(A[p], A[p + 2]) > 90); };
    const cw = w / 4, ch = h / rows, looks = [];
    for (let r = 0; r < rows; r++) { const boxes = [], cells = [];
      for (let i = 0; i < 4; i++) { const x0 = Math.floor(i * cw), x1 = Math.floor((i + 1) * cw), y0 = Math.floor(r * ch), y1 = Math.floor((r + 1) * ch); let a = x1, b = y1, e = x0, f = y0;
        for (let Y = y0 + 1; Y < y1 - 1; Y++) for (let X = x0 + 1; X < x1 - 1; X++) if (fg(X, Y)) { if (X < a) a = X; if (X > e) e = X; if (Y < b) b = Y; if (Y > f) f = Y; }
        if (e <= a || f <= b) { a = x0; b = y0; e = x1; f = y1; } // nothing found: the whole cell
        const pad = 0.06 * Math.max(e - a, f - b); boxes.push([(a - pad) / k, (b - pad) / k, (e - a + 2 * pad) / k, (f - b + 2 * pad) / k]); cells.push([x0 / k, y0 / k, (x1 - x0) / k, (y1 - y0) / k]); }
      looks.push({ name: String(sheet.names[r] || "Look " + (r + 1)).slice(0, 40), group: "", note: "", y: 0, boxes, cells }); }
    return { cols: 4, cell: 0, looks, title: String(sheet.series || "").slice(0, 40) };
  }
  window.ScreenPetSheet = { sliceSheet, sheetList, cutPoses, gridMeta, smallOf, toneOf, findEyes };
})();
