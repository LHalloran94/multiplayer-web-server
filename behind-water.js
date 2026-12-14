// ===== behind-water.js — THE SPACE BEHIND, REAL TO THE WATER (2026-12-14, LIQUIDS AND THE BACKGROUND; agreed with the user in play 10: scratchpad/kickoff_liquids_recess.md). =====
// Underground, where the background is missing, there is room behind the front. This is the water in that room: a second amount for each cell whose background is missing, under the ground line.
//   · ROOM: a cell behind holds as many cells of water as the hole is deep there (`caps`: about 1.35 a cell from the hole's edge, 48 at most). The edge is the rock's own background that was never mined, so filling part of
//     a hole again changes no depth (the page's rule too: 16zzf `wallDeepMap`). ⭐ A background tile is ONE CELL THICK (`THICK`, as it is drawn: the page's `paintThick`), with the space going on behind it: it shuts the front off there
//     (`opn` 0) and takes up its own cell, no more. (Until play 12 it filled the hole to the back: water stood 48 deep on top of a painted wall, never came out under it, and painting pushed all of it to the front.) Rock in FRONT closes nothing: the water goes round behind it.
//   · MOVES (`step`, one every 80 ms): it falls 2 rows a step (the speed of liquid in front), then levels along a row, over the edge at its ends. Whole units (24 = a cell of the front), so none is made or lost.
//   · FRONT AND BEHIND meet cell by cell where no tile is between them, and only where the water RESTS: what falls stays in its plane. What goes through an opening comes off the TOP of the water over it (`settle`), a row a step at most: half as fast as that
//     water could fall: taken from the cell itself it left gaps that went up through the water as bands (play 12).
//   · SIX LIQUIDS: the heavier goes under the lighter, side by side and front to back they trade places. Nothing reacts behind; in front it does, as before.
//   · START: the world's own pools are full behind where they are full in front. Worked out from the generator, so nothing is stored for them; only cells that differ from that are saved, a chunk at a time.
//   · ASLEEP WHEN STILL: only `act` is looked at.
// It knows nothing of the server: what it needs comes in as `host` (the world) and `front` (the liquid in front, for one step). PROCESSOR: ~1–3 ms a step while water moves, nothing when still.
'use strict';
const N = 64, NN = N * N, T = 6, DEEP = 1.35, DMAX = 48, REACH = Math.ceil((DMAX - 1) / DEEP) + 1, WIN = N + 2 * REACH, GONE = 255, PUT = 128;
const LV = 240;          // how finely the page is told how full a cell is
const FALL = 2, RUN = 400, MOST = 5000, THICK = 1;

class BehindWater {
  // host: { rows, cols, cy, full() units in a full cell in front, lim(c) first row with a background of the rock's own, nat(p) that background (a page), ok[256] materials it can be of, fluid(p) the world's own
  //   liquid as a page of ranks + 1 or null, walls(p) what players changed (Map cell → material) or undefined, loaded(p), load(p) → Buffer, save(p, Buffer | null) }
  constructor(host) {
    this.h = host; this.rows = host.rows; this.cols = host.cols; this.cy = host.cy; this.cells = host.rows * host.cols;
    this.R = new Map(); this.act = new Set(); this.out = new Map(); this.capQ = new Set();
    this.o = 0; this._p = -1; this._r = null; this.mask = 0; this.F = null; this.fell = null; this.n = 0; this.made = 0;
    this.st = new Map(); this.J = []; this.W = []; this.P = new Float64Array(T);
    this.stat = { chunks: 0, awake: 0, ms: 0, msMax: 0, toBehind: 0, toFront: 0, lost: 0, cut: 0 };
    this._M = new Int16Array(WIN * WIN); this._S = new Uint8Array(WIN * WIN);
  }
  // ── CHUNKS ──
  get(p) { const r = this.R.get(p); return r || (this.h.loaded(p) ? this.make(p) : null); }
  at(i) { const c = (i / this.rows) | 0, r = i - c * this.rows, p = (c >> 6) * this.cy + (r >> 6); this.o = ((r & 63) << 6) | (c & 63); if (p !== this._p) { this._r = this.get(p); this._p = p; } return this._r; }
  cap(i) { if (i < 0 || i >= this.cells) return 0; const r = this.at(i); return r !== null && r.cap !== null ? r.cap[this.o] : 0; }
  open(i) { if (i < 0 || i >= this.cells) return false; const r = this.at(i); return r !== null && r.opn !== null && r.opn[this.o] === 1; }
  tot(i) { if (i < 0 || i >= this.cells) return 0; const r = this.at(i); return r !== null && r.tot !== null ? r.tot[this.o] : 0; }
  cellOf(p, o) { return (((p / this.cy) | 0) * N + (o & 63)) * this.rows + (p % this.cy) * N + (o >> 6); }
  make(p, quiet) {
    const r = { p, cap: null, opn: null, amt: null, tot: null, fal: null, sent: null, n0: null, k0: null, chg: false, dirty: false }; this.R.set(p, r); this.made++; this._p = -1; this.caps(r, true);
    const buf = this.h.load(p); if (buf && buf.length > 1) this.decode(r, buf);
    if (r.tot) { if (!quiet) { const s = this.outOf(p); for (let o = 0; o < NN; o++) if (r.tot[o]) s.add(o); }
      for (let o = 0; o < NN; o++) if (r.tot[o] > (r.cap ? r.cap[o] : 0)) { this.capQ.add(p); break; } }
    // (water that had stopped at this chunk's edge while it was not there)
    const px = (p / this.cy) | 0, py = p % this.cy; for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) { if (py + dy < 0 || py + dy >= this.cy || px + dx < 0) continue; const q = this.R.get((px + dx) * this.cy + py + dy); if (!q || !(q.chg || r.chg)) continue;
      for (let k = 0; k < N; k++) { const a = dx ? (k << 6) | (dx < 0 ? 0 : 63) : ((dy < 0 ? 0 : 63) << 6) | k, b = dx ? (k << 6) | (dx < 0 ? 63 : 0) : ((dy < 0 ? 63 : 0) << 6) | k; if (r.tot && r.tot[a]) this.act.add(this.cellOf(p, a)); if (q.tot && q.tot[b]) this.act.add(this.cellOf(q.p, b)); } }
    return r;
  }
  alloc(r) { if (r.tot) return; r.amt = new Uint16Array(NN * T); r.tot = new Uint16Array(NN); r.fal = new Uint8Array(NN); if (!r.sent) r.sent = new Uint16Array(NN); }
  outOf(p) { let s = this.out.get(p); if (!s) this.out.set(p, s = new Set()); return s; }
  // how deep each cell of a chunk is, from how far it is from the rock's own background never mined, `REACH` cells round it looked at. `first`: the world's own water put in too
  caps(r, first) {
    const h = this.h, cy = this.cy, px = (r.p / cy) | 0, py = r.p % cy, ok = h.ok, full = h.full(), c0 = px * N, r0 = py * N;
    { const nat = h.nat(r.p), W = h.walls(r.p); let open = false; if (W) for (const v of W.values()) if (v & PUT) { open = true; break; }
      for (let x = 0; x < N && !open && c0 + x < this.cols; x++) { const l = Math.max(0, h.lim(c0 + x) - r0); for (let y = l; y < N; y++) { const v = nat[(y << 6) | x]; if (!v || !ok[v]) { open = true; break; } } }
      if (!open) { r.cap = r.opn = null; return; } }
    const M = this._M, S = this._S, flu = first ? h.fluid(r.p) : null; let ovr = false; M.fill(0); S.fill(0);   /* (S: 1 = room there now · 2 = the world's own hole · 4 = a tile put in a hole) */
    for (let qx = -1; qx <= 1; qx++) for (let qy = -1; qy <= 1; qy++) { const gx = px + qx, gy = py + qy; if (gx < 0 || gy < 0 || gy >= cy || gx * N >= this.cols) continue; const q = gx * cy + gy, nat = h.nat(q), W = h.walls(q), ax = qx * N + REACH, ay = qy * N + REACH;
      const x0 = Math.max(0, -ax), x1 = Math.min(N, WIN - ax, this.cols - gx * N), y0 = Math.max(0, -ay), y1 = Math.min(N, WIN - ay);
      for (let x = x0; x < x1; x++) { const l = h.lim(gx * N + x) - gy * N; for (let y = Math.max(y0, l, gy === 0 ? 1 : 0); y < y1; y++) { const v = nat[(y << 6) | x]; if (v && ok[v]) continue; if (gy * N + y >= this.rows - 1) break; const k = (ay + y) * WIN + ax + x; M[k] = 9999; S[k] = 3; } }
      if (W) for (const [wi, v] of W) { const c = (wi / this.rows) | 0, rr = wi - c * this.rows, x = c - gx * N, y = rr - gy * N; if (x < x0 || x >= x1 || y < y0 || y >= y1 || rr < h.lim(c) || rr >= this.rows - 1) continue; const k = (ay + y) * WIN + ax + x, nv = nat[(y << 6) | x], has = nv && ok[nv];
        if (v === GONE) { M[k] = 9999; S[k] |= 1; ovr = true; } else if (v & PUT || !has || v !== nv) { M[k] = 9999; S[k] = (S[k] & 2) | 4; ovr = true; } } }
    const cap = new Uint16Array(NN), opn = new Uint8Array(NN), sweep = () => {   // (thirds of a cell: 3 straight, 4 across a corner)
      for (let y = 0, i = 0; y < WIN; y++) for (let x = 0; x < WIN; x++, i++) { let d = M[i]; if (!d) continue; if (x && M[i - 1] + 3 < d) d = M[i - 1] + 3; if (y) { if (M[i - WIN] + 3 < d) d = M[i - WIN] + 3; if (x && M[i - WIN - 1] + 4 < d) d = M[i - WIN - 1] + 4; if (x < WIN - 1 && M[i - WIN + 1] + 4 < d) d = M[i - WIN + 1] + 4; } M[i] = d; }
      for (let y = WIN - 1, i = WIN * WIN - 1; y >= 0; y--) for (let x = WIN - 1; x >= 0; x--, i--) { let d = M[i]; if (!d) continue; if (x < WIN - 1 && M[i + 1] + 3 < d) d = M[i + 1] + 3; if (y < WIN - 1) { if (M[i + WIN] + 3 < d) d = M[i + WIN] + 3; if (x < WIN - 1 && M[i + WIN + 1] + 4 < d) d = M[i + WIN + 1] + 4; if (x && M[i + WIN - 1] + 4 < d) d = M[i + WIN - 1] + 4; } M[i] = d; } };
    const deep = (k) => Math.max(1, Math.min(DMAX, Math.round(1 + DEEP * (M[k] / 3 - 1))));
    sweep(); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const k = (y + REACH) * WIN + x + REACH; const o = (y << 6) | x; if (S[k] & 1) { cap[o] = deep(k) * full; opn[o] = 1; } else if (S[k] & 4) cap[o] = Math.max(0, deep(k) - THICK) * full; }
    if (!first && r.tot) for (let o = 0; o < NN; o++) if (cap[o] !== (r.cap ? r.cap[o] : 0)) { const i = this.cellOf(r.p, o); for (const j of [i, i - 1, i + 1, i - this.rows, i + this.rows]) this.act.add(j); this.outOf(r.p).add(o); }
    if (!first && !r.tot) for (let o = 0; o < NN; o++) if (cap[o] && !(r.cap && r.cap[o])) { const i = this.cellOf(r.p, o); for (const j of [i, i - 1, i + 1, i - this.rows, i + this.rows]) this.act.add(j); }
    r.cap = cap; r.opn = opn; if (!flu) return;
    // (the world's own water, as deep as the world made the hole: what players mined since came without water)
    if (ovr) { for (let k = 0; k < M.length; k++) M[k] = S[k] & 2 ? 9999 : 0; sweep(); }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const o = (y << 6) | x, k = (y + REACH) * WIN + x + REACH; if (!flu[o] || !(S[k] & 2)) continue; if (!r.n0) { r.n0 = new Uint16Array(NN); r.k0 = new Uint8Array(NN); this.alloc(r); }
      const n = deep(k) * full, q = flu[o] - 1; r.n0[o] = n; r.k0[o] = q; r.tot[o] = n; r.amt[o * T + q] = n; this.mask |= 1 << q; }
  }
  // a background tile placed or taken at cell `i`, done before the next step. `edge`: it was the rock's own, never mined, so the cells round it are deeper now: the chunks near enough for that too
  wallAt(i, edge) { const c = (i / this.rows) | 0, r = i - c * this.rows, p0 = (c >> 6) * this.cy + (r >> 6); if (this.R.has(p0)) this.capQ.add(p0); if (!edge) return; for (let x = (c - REACH) >> 6; x <= (c + REACH) >> 6; x++) for (let y = (r - REACH) >> 6; y <= (r + REACH) >> 6; y++) if (x >= 0 && y >= 0 && y < this.cy && this.R.has(x * this.cy + y)) this.capQ.add(x * this.cy + y); }
  // look at this cell again (the front changed there): nothing unless it opens on the room behind
  touch(i) { if (this.open(i)) this.act.add(i); }
  // a whole chunk's front against what is behind it: water that stands there asleep, seen late. `F`: the front
  check(p, F) { const r = this.R.get(p); if (!r || !r.cap) return; for (let o = 0; o < NN; o++) { const C = r.cap[o]; if (!C || !r.opn[o]) continue; const i = this.cellOf(p, o), b = r.tot ? r.tot[o] : 0, a = F.tot(i); if (!a && !b) continue; const k = F.cap(i); if (k && Math.abs(a - b * k / C) > 1.01) this.act.add(i); } }
  // ── AMOUNTS ── (plane 0 = the front, 1 = behind)
  add(i, rk, d) { const r = this.at(i), o = this.o; this.alloc(r); r.amt[o * T + rk] += d; r.tot[o] += d; r.chg = r.dirty = true; if (d > 0) this.mask |= 1 << rk; const s = this.outOf(r.p); s.add(o); this.act.add(i); for (const j of [i - 1, i + 1, i - this.rows, i + this.rows]) if (this.tot(j) > 0) { this.act.add(j); if (j === i - 1) { const q = this.at(j); this.outOf(q.p).add(this.o); } } }
  has(pl, i, rk) { if (!pl) return this.F.get(i, rk); const r = this.at(i); return r && r.amt ? r.amt[this.o * T + rk] : 0; }
  give(pl, i, rk, d) { if (pl) this.add(i, rk, d); else { this.F.add(i, rk, d); if (this.cap(i) > 0) this.act.add(i); } }
  // `m` units from one cell to another, the heaviest first or the lightest → the one most of it was
  move(pa, i, pb, j, m, heavy) { let top = 4, most = 0; for (let q = 0; q < T && m > 0; q++) { const rk = heavy ? q : T - 1 - q, d = Math.min(this.has(pa, i, rk), m); if (!d) continue; this.give(pa, i, rk, -d); this.give(pb, j, rk, d); m -= d; if (d > most) { most = d; top = rk; } } return top; }
  swap(pa, i, pb, j, a, b, m) { this.give(pa, i, a, -m); this.give(pb, j, b, -m); this.give(pa, i, b, m); this.give(pb, j, a, m); }
  // two cells side by side trade what one has more of than the other (their amounts stay)
  blend(pa, i, Ca, pb, j, Cb) { let a = -1, b = -1, fa = 0.08, fb = -0.08; for (let q = 0; q < T; q++) { const d = this.has(pa, i, q) / Ca - this.has(pb, j, q) / Cb; if (d > fa) { fa = d; a = q; } else if (d < fb) { fb = d; b = q; } } if (a < 0 || b < 0) return;
    const m = Math.min(Math.max(1, Math.floor(0.25 * Math.min(fa, -fb) * Math.min(Ca, Cb))), this.has(pa, i, a), this.has(pb, j, b)); if (m > 0) this.swap(pa, i, pb, j, a, b, m); }
  // does what is in this cell behind stand on something: a floor, or a cell as good as full
  rest(i) { const C = this.cap(i + 1); return !C || this.tot(i + 1) * 32 >= C * 31 - 31; }
  falls(i, a, rk) { const r = this.at(i); if (r && r.fal) r.fal[this.o] = 1; if (this.fell && a > 0) this.fell(i, a, rk); }
  // ── ONE STEP ── `F`: the front: { cap(i) units a cell can hold, 0 = closed; tot(i); get(i, rank); add(i, rank, d); rests(i) } · `fell(i, units, rank)`: water that starts to fall there · `ms`: at most
  step(F, fell, ms) {
    const t0 = performance.now(), end = t0 + (ms || 8), H = this.rows; this.F = F; this.fell = fell; this._p = -1; this.n++;
    if (this.capQ.size) { for (const p of [...this.capQ]) { if (performance.now() > t0 + 4) break; this.capQ.delete(p); const r = this.R.get(p); if (!r) continue; this.caps(r, false); this._p = -1; const over = []; if (r.tot) for (let o = 0; o < NN; o++) { const x = r.tot[o] - (r.cap ? r.cap[o] : 0); if (x > 0) over.push(this.cellOf(p, o), x); } if (over.length) this.spread(over); } }
    if (!this.act.size) { this.done(t0); return 0; }
    // (a great deal awake at once is taken `MOST` at a time)
    const L = []; if (this.act.size <= MOST) { for (const i of this.act) L.push(i); this.act.clear(); } else for (const i of this.act) { L.push(i); this.act.delete(i); if (L.length >= MOST) break; } L.sort((a, b) => (b % H) - (a % H)); const st = this.st; st.clear(); let cut = -1;
    // it falls, the lowest first
    for (let x = 0; x < L.length; x++) { const i = L[x]; if ((x & 255) === 255 && performance.now() > end) { cut = x; break; } const t = this.tot(i); if (!t) continue; let j = i; for (let k = 0; k < FALL; k++) { const C = this.cap(j + 1); if (!C || C <= this.tot(j + 1)) break; j++; if (this.tot(j) > 0) break; }
      if (j === i) { this.at(i); this._r.fal[this.o] = 0; continue; }
      const m = Math.min(t, this.cap(j) - this.tot(j)), was = (this.at(i), this._r.fal[this.o]), rs = this.rest(i), rk = this.move(1, i, 1, j, m, true); if (!rs && !was) { if (this.fell) this.fell(i, m, rk); if (m < t) { this.at(i); this._r.fal[this.o] = 1; } } if (m === t) { this.at(i); this._r.fal[this.o] = 0; }
      const rj = this.rest(j); this.at(j); this._r.fal[this.o] = rj ? 0 : 1; }
    if (cut >= 0) { for (let x = cut; x < L.length; x++) this.act.add(L[x]); L.length = cut; this.stat.cut++; }
    // it levels, a row at a time
    for (let x = 0; x < L.length; x++) { const i = L[x]; if (st.get(i) === this.n || !this.tot(i) || !this.rest(i)) continue; if (performance.now() > end) { for (; x < L.length; x++) this.act.add(L[x]); this.stat.cut++; break; } this.level(i); }
    // the heavier goes under the lighter
    if (this.mask & (this.mask - 1)) for (const i of L) { if (!this.tot(i) || !this.tot(i + 1) || !this.rest(i)) continue; let a = -1, b = -1; for (let q = 0; q < T && a < 0; q++) if (this.has(1, i, q)) a = q; for (let q = T - 1; q >= 0 && b < 0; q--) if (this.has(1, i + 1, q)) b = q; if (a < b) this.swap(1, i, 1, i + 1, a, b, Math.ceil(Math.min(this.has(1, i, a), this.has(1, i + 1, b)) / 2)); }
    // front and behind, to one height. First what each cell would do, all from the same moment; then it is done, a column at a time
    const both = new Set(L); if (this.act.size <= MOST) for (const i of this.act) both.add(i); let late = 0; const out = new Map(), fro = [];
    for (const i of both) { if ((++late & 255) === 0 && performance.now() > end + 2) late = -1e9; if (late < 0) { this.act.add(i); continue; } if (!this.open(i)) continue; const C = this.cap(i), k = F.cap(i); if (!C || !k) continue; const a = F.tot(i), b = this.tot(i); if (!a && !b) continue; const d = a - b * k / C;
      if (d >= 1) { const m = Math.min(Math.max(1, Math.floor(d / (1 + k / C) / 2)), a, C - b); if (m <= 0 || !F.rests(i)) continue; const c = (i / H) | 0; let g = out.get(c); if (!g) out.set(c, g = []); g.push([i, m, k]); }
      else if (d < -1) { const m = Math.min(Math.max(1, Math.floor(-d / (1 + k / C) / 2)), b, k - a); if (m > 0 && this.rest(i)) fro.push(i, m); }
      else if (a && b && this.rest(i)) this.blend(0, i, k, 1, i, C); }
    for (const g of out.values()) { let sum = 0, u = 0, v = 0; for (const e of g) sum += e[1]; const most = g[0][2], f = Math.min(1, most / sum); g.sort((x, y) => y[0] - x[0]);
      for (const [i, w] of g) { u += w * f; const m = Math.min(w, Math.round(u) - v, F.tot(i)); if (m <= 0) continue; v += m; const rk = this.move(0, i, 1, i, m, false); this.stat.toBehind += m; if (!this.rest(i)) this.falls(i, m, rk); }
      if (v < sum) for (const e of g) this.act.add(e[0]); this.settle(g[0][0]); }
    for (let x = 0; x < fro.length; x += 2) { const m = Math.min(fro[x + 1], F.cap(fro[x]) - F.tot(fro[x])); if (m > 0) { this.move(1, fro[x], 0, fro[x], m, false); this.stat.toFront += m; } }
    this.done(t0); return L.length;
  }
  // a column in front that gave water through an opening, from its lowest such cell up: what stands over it comes down now, so its top goes down and no gap is left in it. One liquid: straight off the top
  settle(i) { const F = this.F, lo = i - i % this.rows; let t = i, rk = -1, pure = true; for (let j = i; j >= lo && i - j < 400 && F.cap(j); j--) { const n = F.tot(j); if (!n) { if (j === i) continue; break; } t = j; if (rk < 0) for (let q = 0; q < T; q++) if (F.get(j, q)) { rk = q; break; } if (F.get(j, rk) !== n) pure = false; }
    for (let d = i, s = pure ? t : i - 1; d > t;) { if (s >= d) { if (pure) break; s = d - 1; } const need = F.cap(d) - F.tot(d); if (need <= 0) { d--; continue; } const m = Math.min(need, F.tot(s)); if (m > 0) this.move(0, s, 0, d, m, true); if (!F.tot(s)) { if (pure) s++; else if (--s < t) break; } } }
  done(t0) { const d = performance.now() - t0, s = this.stat; s.ms = +(s.ms * 0.95 + d * 0.05).toFixed(3); if (d > s.msMax) s.msMax = +d.toFixed(2); s.awake = this.act.size; s.chunks = this.R.size; this.F = this.fell = null; }
  // all the cells beside each other in a row that rest, to one height; at their ends, over the edge
  level(i0) {
    const J = this.J, H = this.rows, st = this.st, n = this.n; J.length = 0; J.push(i0); st.set(i0, n);
    for (const d of [-H, H]) { let j = i0 + d, k = 0; for (; k < RUN; k++, j += d) { if (!this.cap(j)) { j = -1; break; } if (!this.rest(j)) break; J.push(j); st.set(j, n); } if (j < 0 || k >= RUN) continue;
      const q = j - d, t = this.tot(q), C = this.cap(j), m = Math.min(Math.ceil(t * 0.4), C - this.tot(j)); if (m > 0 && t > (this.cap(q) >> 8)) { const rk = this.move(1, q, 1, j, m, false); this.falls(j, m, rk); } }
    // (on water, not on a floor: all the way at once. Half, and what had just fallen in stood there for a moment as a slab to the back of the cave: play 12, 'it immediately jumps to drawing to fill the entire background')
    const sh = this.cap(i0 + 1) ? 0 : 1; let V = 0, K = 0, big = false; for (const j of J) { V += this.tot(j); K += this.cap(j); } if (!V) return;
    // (what each should hold, adding up to exactly what there is; then half the way there, taking no more than there is room given for: what had no place went back where it came from, and the row never slept)
    const W = this.W; W.length = 0; let cu = 0, at = 0; for (const j of J) { cu += this.cap(j); const e = Math.floor(V * cu / K), w = e - at; at = e; W.push(w); if (Math.abs(this.tot(j) - w) > Math.max(1, this.cap(j) >> 7)) big = true; }
    if (big) { const P = this.P.fill(0); let need = 0, left = 0; for (let x = 0; x < J.length; x++) { const d = W[x] - this.tot(J[x]); W[x] = d; if (d > 0) need += (d + sh) >> sh; }
      for (let x = 0; x < J.length && left < need; x++) { if (W[x] >= 0) continue; let m = Math.min((sh - W[x]) >> sh, need - left); for (let q = T - 1; q >= 0 && m > 0; q--) { const d = Math.min(this.has(1, J[x], q), m); if (d) { this.add(J[x], q, -d); P[q] += d; m -= d; left += d; } } }
      for (let x = 0; x < J.length && left > 0; x++) { if (W[x] <= 0) continue; let m = Math.min((W[x] + sh) >> sh, left); left -= m; for (let q = T - 1; q >= 0 && m > 0; q--) { const d = Math.min(P[q], m); if (d) { this.add(J[x], q, d); P[q] -= d; m -= d; } } } }
    // (several liquids in the row: the same share of each in every cell, then the heavy one goes down from all of them at once)
    if (this.mask & (this.mask - 1)) { const R = new Float64Array(T); let left = 0, off = false; for (const j of J) for (let q = 0; q < T; q++) { const v = this.has(1, j, q); R[q] += v; left += v; }
      for (let x = 0; x < J.length && !off; x++) { const t = this.tot(J[x]); for (let q = 0; q < T && t; q++) { const e = Math.abs(this.has(1, J[x], q) - R[q] * t / left); if (e > 2 && e > 0.08 * t) { off = true; break; } } }
      if (off) for (const j of J) { const t = this.tot(j); if (!t) continue; const g = []; let n = 0, f = 1; for (let q = 0; q < T; q++) { f = Math.floor(R[q] * t / left); g.push(f); n += f; } for (let q = 0; n < t; q = (q + 1) % T) if (R[q] > g[q]) { g[q]++; n++; } left -= t; for (let q = 0; q < T; q++) { R[q] -= g[q]; const d = g[q] - this.has(1, j, q); if (d) this.add(j, q, d); } } }
  }
  // units too many in cells behind (tiles were put there; [cell, how many, …]): up to the top of the water behind, right over them; else the nearest room behind; only where there is none, in front
  spread(over) {
    const F = this.F, C = this.cells, H = this.rows, P = new Float64Array(T); let x = 0; const put = (pl, i, room) => { let m = Math.min(room, x); if (m <= 0) return; x -= m; for (let q = 0; q < T && m > 0; q++) { const d = Math.min(P[q], m); if (d) { this.give(pl, i, q, d); P[q] -= d; m -= d; } } };
    for (let k = 0; k < over.length; k += 2) { let m = over[k + 1]; for (let q = T - 1; q >= 0 && m > 0; q--) { const d = Math.min(this.has(1, over[k], q), m); if (d) { this.add(over[k], q, -d); P[q] += d; m -= d; x += d; } } }
    for (let k = 0; k < over.length && x > 0; k += 2) { let left = over[k + 1]; for (let j = over[k] - 1, n = 0; n < 400 && left > 0 && j % H !== H - 1; j--, n++) { const c = this.cap(j); if (!c) break; const m = Math.min(left, c - this.tot(j)); if (m > 0) { const x0 = x; put(1, j, m); left -= x0 - x; } } }
    for (let both = 0; both < 2 && x > 0; both++) { const seen = new Set(), Q = []; for (let k = 0; k < over.length; k += 2) { seen.add(C + over[k]); Q.push(C + over[k]); }
      for (let h = 0; h < Q.length && h < 20000 && x > 0; h++) { const pl = Q[h] >= C ? 1 : 0, i = Q[h] - pl * C; put(pl, i, pl ? this.cap(i) - this.tot(i) : F.cap(i) - F.tot(i));
        for (const q of [Q[h] + 1, Q[h] - H, Q[h] + H, Q[h] - 1, both ? (1 - pl) * C + i : -1]) { const p = q >= C ? 1 : 0, j = q - p * C; if (q < 0 || j < 0 || j >= C || seen.has(q) || (p === pl && i % H === 0 && j === i - 1)) continue; if (p !== pl && !this.open(i) && !(pl && h * 2 < over.length)) continue; if (!(p ? this.cap(j) : F.cap(j))) continue; seen.add(q); Q.push(q); } } }
    if (x > 0) this.stat.lost += x;
  }
  // ── TO THE PAGE ── runs down a column: [first cell, how many, how full (of `LV`), rank]. What falls is told as nothing here (the page draws it falling), and so is a film too thin to see
  seen(r, o) { if (!r.tot || !r.tot[o] || !r.cap || !r.cap[o]) return 0; const i = this.cellOf(r.p, o), C = this.cap(i + 1); if (C && this.tot(i + 1) * 20 < C * 17) return 0; const v = Math.min(LV, Math.round(LV * r.tot[o] / r.cap[o])); if (v < LV / 24) return 0;
    let k = 0; for (let q = 1; q < T; q++) if (r.amt[o * T + q] > r.amt[o * T + k]) k = q; return v | (k << 8); }
  runs(p, list, val, out) { const K = list.map(o => ((o & 63) << 6) | (o >> 6)).sort((a, b) => a - b); for (let x = 0; x < K.length;) { const k = K[x], v = val(((k & 63) << 6) | (k >> 6)); let n = 1; while (x + n < K.length && K[x + n] === k + n && (k & 63) + n < N && val((((k + n) & 63) << 6) | ((k + n) >> 6)) === v) n++; out.push(this.cellOf(p, ((k & 63) << 6) | (k >> 6)), n, v & 255, v >> 8); x += n; } }
  // …what changed since the last time
  flush() { if (!this.out.size) return null; this._p = -1; const out = []; for (const [p, s] of this.out) { const r = this.R.get(p); if (!r || !r.sent) continue; const L = []; for (const o of s) { const v = this.seen(r, o); if (v !== r.sent[o]) { r.sent[o] = v; L.push(o); } } if (L.length) this.runs(p, L, (o) => r.sent[o], out); } this.out.clear(); return out.length ? out : null; }
  // …all of these chunks, for someone who has just come near
  forChunks(chunks) { this._p = -1; const out = [], all = [];
    for (const p0 of chunks) { const p = p0 | 0; let r = this.R.get(p); if (!r) { if (!this.h.loaded(p)) continue; r = this.make(p, true); if (r.sent) all.push(r); } }
    for (const r of all) for (let o = 0; o < NN; o++) r.sent[o] = this.seen(r, o);
    for (const p0 of chunks) { const r = this.R.get(p0 | 0); if (!r || !r.sent) continue; const L = []; for (let o = 0; o < NN; o++) if (r.sent[o]) L.push(o); if (L.length) this.runs(r.p, L, (o) => r.sent[o], out); } return out; }
  // ── KEPT ── only the cells that are not as the world made them: [units in a full cell] then, each, its place (2 bytes), which liquids (a bit each; 0 = empty), how much of each (2 bytes)
  encode(r) { const b = [this.h.full()]; if (r.tot) for (let o = 0; o < NN; o++) { const t = r.tot[o], n = r.n0 ? r.n0[o] : 0; if (n ? t === n && r.amt[o * T + r.k0[o]] === n : !t) continue; let m = 0; for (let q = 0; q < T; q++) if (r.amt[o * T + q]) m |= 1 << q; b.push(o & 255, o >> 8, m); for (let q = 0; q < T; q++) if (m & (1 << q)) { const v = r.amt[o * T + q]; b.push(v & 255, v >> 8); } } return b.length > 1 ? Buffer.from(b) : null; }
  decode(r, buf) { this.alloc(r); const f = this.h.full() / buf[0]; for (let k = 1; k + 2 < buf.length;) { const o = buf[k] | (buf[k + 1] << 8), m = buf[k + 2]; k += 3; let t = 0; for (let q = 0; q < T; q++) { let v = 0; if (m & (1 << q)) { v = Math.round((buf[k] | (buf[k + 1] << 8)) * f); k += 2; this.mask |= 1 << q; } r.amt[o * T + q] = v; t += v; } r.tot[o] = t; this.act.add(this.cellOf(r.p, o)); } r.chg = true; }
  // changed chunks written, `max` of them at most; those nobody is near let go
  save(max) { let n = 0; for (const r of this.R.values()) { if (!r.dirty) continue; if (n++ >= max) break; r.dirty = false; this.h.save(r.p, this.encode(r)); } return n; }
  sweep() { for (const [p, r] of this.R) if (!r.dirty && !this.h.loaded(p)) { this.R.delete(p); this.out.delete(p); } this._p = -1; }
  // how many units a full cell holds was changed (a debug setting)
  rescale(f) { for (const r of this.R.values()) { if (r.n0) for (let o = 0; o < NN; o++) r.n0[o] = Math.round(r.n0[o] * f); if (r.tot) for (let o = 0; o < NN; o++) { let t = 0; for (let q = 0; q < T; q++) t += r.amt[o * T + q] = Math.round(r.amt[o * T + q] * f); r.tot[o] = t; if (t) this.act.add(this.cellOf(r.p, o)); } if (r.chg) r.dirty = true; this.capQ.add(r.p); } }
  sum() { let s = 0; for (const r of this.R.values()) if (r.tot) for (let o = 0; o < NN; o++) s += r.tot[o]; return s; }
}
module.exports = { BehindWater, LV };
