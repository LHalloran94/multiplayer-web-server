// ==============================================================================================================
//  ground-behind.js — THE GROUND BEHIND (2026-12-19, THE BACKGROUND IN BLOCKS step 4; agreed with the user: water above the ground held in by the ground behind it, craters closed on all sides).
//
//  This exact file runs in THREE places:
//    • the extension bundle inlines it (build.js / dev/serve.js → `self.MWBack`): 16zzh `bkBuild` makes the blocks behind you by `row`
//    • server/index.js requires it: what holds water above the ground is what you see behind it
//    • as a WORKER of the server (the end of this file): `basins`, ~1 s a stretch of 3072 columns, never on the game's own thread
//  ⚠️ ONE RULE, so the rim the water stands at is the rim you see.  🟥 It never reads water, the camera or what was dug: the same for everyone, dry or wet. Rows count down: a bigger row is lower.
//
//  `job`    a stretch: its columns and the natural ground line over them (P more each side), how long the ground follows it (`fol`, 0.5 = the setting's 50), the craters
//  `row`    the ground `q` cells back, for every column: its row in H, and (px, may be null) the same × 8 in two bytes + the column it is made of
//  `basins` the CLOSED HOLLOWS of a stretch: where water would stand. The ground in front of you closes the near side (the world is a slice there). A tree: two hollows side by side, and the one they become
//           when the saddle between them is under water. What leads to the sea, a lake, the far end (D cells back) or past a thousand columns is open
// ==============================================================================================================
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else (root || (typeof self !== 'undefined' ? self : globalThis)).MWBack = api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';
  const P = 202, D = 448, WMAX = 1024;
  const rn = (a, b, s) => { let h = (Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(s, 1274126177)) | 0; h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const n2 = (x, z, s) => { const i = Math.floor(x), j = Math.floor(z); let u = x - i, v = z - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); const a = rn(i, j, s), b = rn(i + 1, j, s), c = rn(i, j + 1, s), d = rn(i + 1, j + 1, s); return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v; };
  const sm = (a, b, v) => { const q = Math.max(0, Math.min(1, (v - a) / (b - a))); return q * q * (3 - 2 * q); };
  // `cr`: the craters, [middle column, rim radius, the ground line from middle − n to middle + n] (n = 2.4 radii: past that nothing of it is left)
  const crSpan = (R) => Math.ceil(R * 2.4) + 2;
  function job(c0, w, rowAt, fol, cr) {
    const n = w + 2 * P, S = new Float64Array(n + 1); for (let i = 0; i < n; i++) S[i + 1] = S[i] + rowAt(c0 - P + i);
    return { c0, w, n, S, fol, cr: (cr || []).filter(k => k[0] + crSpan(k[1]) > c0 && k[0] - crSpan(k[1]) < c0 + w) };
  }
  // ⭐ THE RULE. Right behind you it is your own ground line. Going back that line wanders sideways and is evened out, and lets go to country of its own after a length that differs from place to place (`Lp`,
  //   20 to 300 cells): so a hollow in front may close soon or run far back as a winding arm, and is never as deep going back as it is wide by rule (the user: 'all bodies of water are roughly square or circular?')
  //   (`a`, `b`: only those columns of the stretch; a column's ground never depends on where the stretch begins, as long as the ground line is known `P` columns to both sides of it)
  function row(J, q, H, px, a, b) {
    const { c0, w, n, S, fol, cr } = J, at = (t) => { t = Math.max(0, Math.min(n, t)); const i = Math.min(n - 1, Math.floor(t)); return S[i] + (S[i + 1] - S[i]) * (t - i); }, box = (c, r) => (at(c + r + 0.5) - at(c - r - 0.5)) / (Math.min(n, c + r + 0.5) - Math.max(0, c - r - 0.5));
    const z = q + 0.5, hw = Math.min(14, z * 0.9), wan = Math.min(z * 0.7, 70) * sm(0.6, 14, z), fine = sm(1, 12, z) * (1 - 0.75 * sm(70, 230, z));   /* (the small bumps die out going back: the far land has none) */
    a = a || 0; if (b == null) b = w; for (let x = a, o = q * w + a, j = o * 4; x < b; x++, o++, j += 4) { const c = c0 + x; let h = S[x + P + 1] - S[x + P], u = x + P;
      if (q > 1) { const Lp =   /* (2026-12-15: the first two rows are the two layers at the top, the wall you can mine and the permanent one behind it, both with your own ground line; the country behind starts past them) */
         4 + fol * (16 + 300 * Math.pow(n2(c / 95, z / 400, 12), 2.2)), b = sm(Lp * 0.35, Lp, z), wd = (n2(c / 110, z / 80, 11) - 0.5) * 2 * wan, front = b < 1 ? box(x + P + wd, hw) : 0;
        const own = b > 0 ? box(x + P, 200) + 1 + (n2(c / 170, z / 140, 13) - 0.5) * 30 + (n2(c / 62, z / 54, 14) - 0.5) * 14 + (n2(c / 24, z / 22, 15) - 0.5) * 4 : 0;
        // (the column it is made of: the one its height came from, and wandering more the further back, or a narrow patch in front would run back as a strip)
        u = Math.max(0, Math.min(n - 1, Math.round(u + wd + (n2(c / 52, z / 40, 17) - 0.5) * 2 * Math.min(90, z * 0.8) + (n2(c / 4, z / 4, 18) - 0.5) * Math.min(3, z * 0.5))));
        h = front * (1 - b) + own * b;
        // ⭐ A CRATER IS A BOWL (the user: 'surrounded on all sides, including the background'): the ground line across it turned round its middle, one side into the other; its rim and the top of its slope all the way round, gone past 2.4 radii
        for (const [m, R, L] of cr) { const d = c - m, r = Math.hypot(d, z), k = 1 - sm(1.6 * R, 2.4 * R, r); if (k <= 0) continue; const N = (L.length - 1) >> 1, g = (t) => { const i = Math.max(0, Math.min(2 * N - 1, Math.floor(t + N))), f = Math.max(0, Math.min(1, t + N - i)); return L[i] + (L[i + 1] - L[i]) * f; }, t = (d / r + 1) / 2; h = h * (1 - k) + (g(-r) * (1 - t) + g(r) * t) * k; }
        h = Math.round(h + (n2(c / 9, z / 9, 16) - 0.5) * 2 * fine); }
      H[o] = h; if (px) { px[j + 2] = u >> 8; px[j + 3] = u & 255; h *= 8; px[j] = h >> 8; px[j + 1] = h & 255; } }
  }
  // The ground is put under water from its lowest cell up, joining what touches. A hollow: { c, z its lowest cell, y the row its water can rise to (its top), bot the row under its first water, area[k] how many cells the k-th row up holds,
  //   ch the ones it is made of (two, or more that meet in one row), up the one it becomes part of (−1: past `y` it runs out), c0, c1 its columns }. Under 2 rows or 30 cells = a dent, part of what it opens into. → { H, nodes, front: the hollow each column's own ground line lies in (−1 none) }
  function basins(J, sea, lake) {
    const w = J.w, N = w * D, H = new Int16Array(N); for (let q = 0; q < D; q++) row(J, q, H, null);
    let lo = 1e9, hi = -1e9; for (let i = 0; i < N; i++) { if (H[i] < lo) lo = H[i]; if (H[i] > hi) hi = H[i]; } const n = new Int32Array(hi - lo + 2); for (let i = 0; i < N; i++) n[hi - H[i] + 1]++; for (let k = 1; k < n.length; k++) n[k] += n[k - 1]; const O = new Int32Array(N); for (let i = 0; i < N; i++) O[n[hi - H[i]]++] = i;
    const up = new Int32Array(N).fill(-1), root = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; }, of = new Int32Array(N).fill(-1), T = [], alias = [], cn = new Int32Array(N).fill(-2);   // (`cn`: the hollow of a root, −1 open)
    const real = (k) => { while (k >= 0 && alias[k] !== k) k = alias[k]; return k; };
    const rise = (t, s) => { for (let r = t.last - 1; r >= s; r--) { t.area.push(t.a); t.vol += t.a; } if (s < t.last) t.last = s; };   // (rows s … last−1 hold every cell it has so far)
    const big = (t) => t.bot - t.last >= 2 && t.vol >= 30;
    const empty = (t) => t.ch && t.last === t.bot;   // (made in this very row: holds nothing of its own yet. 🟥 Never kept so: it would have the name of one of its parts)
    const close = (t, s) => { rise(t, s); t.y = s; if (empty(t)) { for (const j of t.ch) T[j].up = -1; alias[t.id] = -1; } else if (!big(t) && !t.ch) { alias[t.id] = -1; } };
    const eat = (a, b) => { for (let k = 0; k < b.area.length; k++) { const r = b.bot - 1 - k, j = a.bot - 1 - r; if (j >= 0 && j < a.area.length) { a.area[j] += b.area[k]; a.vol += b.area[k]; } else if (j < 0 && !a.ch) { const add = -j, pad = new Array(add).fill(0); a.area = pad.concat(a.area); a.bot += add; a.area[0] += b.area[k]; a.vol += b.area[k]; a.c = b.c; a.z = b.z; } } a.a += b.a; a.c0 = Math.min(a.c0, b.c0); a.c1 = Math.max(a.c1, b.c1); alias[b.id] = a.id; };
    const mk = (c, z, bot, a, c0, c1, ch) => { const t = { id: T.length, c, z, y: -1, bot, last: bot, a, vol: 0, area: [], c0, c1, ch, up: -1 }; T.push(t); alias.push(t.id); return t; };
    for (let e = 0; e < N; e++) { const i = O[e], q = (i / w) | 0, x = i - q * w, s = H[i]; up[i] = i; let k = -2, open = x === 0 || x === w - 1 || q === D - 1 || s >= sea || (q === 0 && lake && lake[x]);
      for (let d = 0; d < 4; d++) { const j = d === 0 ? (x ? i - 1 : -1) : d === 1 ? (x < w - 1 ? i + 1 : -1) : d === 2 ? i - w : i + w; if (j < 0 || j >= N || up[j] < 0) continue; const r = root(j), m = root(i); if (r === m) continue; const b = cn[r]; up[m] = r;
        if (b === -1) { open = true; if (k >= 0) { close(T[k], s); k = -2; } cn[r] = -1; continue; }
        if (open) { if (b >= 0) close(T[b], s); cn[r] = -1; k = -2; continue; }
        if (k < 0) { k = b; cn[r] = k; continue; }
        const A = T[k], B = T[b]; rise(A, s); rise(B, s); const sA = A.ch || big(A), sB = B.ch || big(B);
        if (sA && sB) { const ch = []; for (const t of [A, B]) if (empty(t)) ch.push(...t.ch); else { t.y = s; ch.push(t.id); }
          const l = ch.map(j => T[j]).reduce((p, t) => t.bot > p.bot || (t.bot === p.bot && (t.z < p.z || (t.z === p.z && t.c < p.c))) ? t : p), M = mk(l.c, l.z, s, A.a + B.a, Math.min(A.c0, B.c0), Math.max(A.c1, B.c1), ch);
          for (const t of [A, B]) if (empty(t)) alias[t.id] = M.id; for (const j of ch) T[j].up = M.id; k = M.id; }
        else { const a = sA || (!sB && A.vol >= B.vol) ? A : B; eat(a, a === A ? B : A); k = a.id; } cn[r] = k; }
      const r = root(i); if (open) { cn[r] = -1; of[i] = -1; continue; } const c = J.c0 + x; if (k < 0) k = mk(c, q, s, 0, c, c, null).id; const t = T[k]; rise(t, s); if (Math.max(t.c1, c) - Math.min(t.c0, c) > WMAX) { close(t, s); cn[r] = -1; of[i] = -1; continue; }
      t.a++; if (c < t.c0) t.c0 = c; if (c > t.c1) t.c1 = c; cn[r] = k; of[i] = k; }
    const nodes = new Map(), front = new Int32Array(w).fill(-1); const take = (k) => { k = real(k); if (k < 0 || nodes.has(k)) return; const t = T[k]; if (t.y < 0) return; nodes.set(k, t); if (t.ch) for (const j of t.ch) take(j); if (t.up >= 0) take(t.up); };
    for (let x = 0; x < w; x++) { const k = real(of[x]); if (k >= 0 && T[k].y >= 0) { front[x] = k; take(k); } }
    return { H, front, nodes: [...nodes.values()].map(t => ({ id: t.id, c: t.c, z: t.z, y: t.y, bot: t.bot, area: t.area, ch: t.ch ? t.ch.map(real) : null, up: t.up >= 0 ? real(t.up) : -1, c0: t.c0, c1: t.c1 })) };
  }
  return { P, D, WMAX, rn, n2, sm, crSpan, job, row, basins };
});
// (the server's worker: one stretch at a time)
if (typeof module !== 'undefined' && module.exports && typeof require === 'function') { const W = require('worker_threads');
  if (!W.isMainThread && W.workerData && W.workerData.mwBack) { const M = module.exports; W.parentPort.on('message', (m) => { const t0 = Date.now(), J = M.job(m.c0, m.w, (c) => m.rows[c - m.c0 + M.P], m.fol, m.cr), B = M.basins(J, m.sea, m.lake); W.parentPort.postMessage({ k: m.k, gen: m.gen, c0: m.c0, front: B.front, nodes: B.nodes, ms: Date.now() - t0 }); }); } }
