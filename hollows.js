// ===== hollows.js — WATER HELD ABOVE THE GROUND (2026-12-19, THE BACKGROUND IN BLOCKS step 4; the user's yes). =====
// Above the natural ground line only the sea and the lakes held water; the rest ran away behind the land. Now a hollow whose ground behind closes it (ground-behind.js `basins`, the ground you see) keeps it, and fills to the lowest place of its rim.
//   · A HOLLOW holds cells of water (`vol`), as a lake does: what stands in front over its level goes into it, what is missing in front under its level comes out of it (index.js `behindTick`, the same lines as for a lake).
//   · FULL, it runs over the saddle into the one beside it, and when both are full they are one water (`up`), up to that one's rim; past the last rim it runs away as before.
//   · Worked out 1024 columns at a time by a worker, only where water rests or where some was saved (`ask`): until the answer comes the water waits where it is (`at` → undefined). Kept: what each holds, nothing else.
//   · WATER only. Other liquids in a closed hollow stay where they lie in front (lava in craters: later).
// It knows nothing of the server: `host` = { cols, sea, row(c), lake(c), cr() the craters, load() → [[key, region, vol]], save(key, region, vol | 0), send(msg), wake(c0, r0, c1, r1) }
'use strict';
const path = require('path'), { Worker } = require('worker_threads'), GB = require('./ground-behind.js');
const RW = 1024, EPS = 1e-6, waiting = new Map(); let W = null, seq = 0;
function worker() {
  if (W) return W; W = new Worker(path.join(__dirname, 'ground-behind.js'), { workerData: { mwBack: 1 } }); W.unref();
  W.on('message', (m) => { const f = waiting.get(m.k); waiting.delete(m.k); if (f) f(m); }); W.on('error', (e) => { console.error('[hollows] worker', e.message); W = null; for (const f of [...waiting.values()]) f(null); waiting.clear(); }); return W;
}
const full = (n) => (!n.ch || n.ch.every(full)) && n.vol >= n.cap - EPS;
const total = (n) => n.vol + (n.ch ? n.ch.reduce((s, q) => s + total(q), 0) : 0);
const rootOf = (n) => { while (n.up) n = n.up; return n; };
const gap = (n, c) => Math.max(0, n.c0 - c, c - n.c1);
function level(n) { let v = n.vol; for (let k = 0; k < n.area.length; k++) { if (v <= n.area[k] + EPS) return n.bot - k - Math.min(1, v / n.area[k]); v -= n.area[k]; } return n.y; }
class Hollows {
  constructor(host) { this.h = host; this.on = true; this.reg = new Map(); this.nodes = new Map(); this.flowing = new Set(); this.dirty = new Set(); this.sent = new Map(); this.saved = new Map(); this.gen = 0; this.stat = { regions: 0, ms: 0, msMax: 0, lost: 0 };
    for (const [key, k, vol] of host.load()) { this.saved.set(key, vol); } this.wake0 = [...new Set(host.load().map(e => e[1]))]; }
  start() { for (const k of this.wake0.splice(0)) this.ask(k); }
  ask(k) { if (this.reg.has(k)) return; this.reg.set(k, null); const t0 = Date.now(), H = this.h, c0 = k * RW - RW, w = RW * 3, n = w + 2 * GB.P, rows = new Int16Array(n), lake = new Uint8Array(w), cl = (c) => Math.max(0, Math.min(H.cols - 1, c)), gen = this.gen, id = ++seq;
    for (let i = 0; i < n; i++) rows[i] = H.row(cl(c0 - GB.P + i)); for (let x = 0; x < w; x++) lake[x] = c0 + x < 0 || c0 + x >= H.cols || H.lake(c0 + x) ? 1 : 0;
    waiting.set(id, (m) => { if (gen !== this.gen) return; if (!m) { this.reg.delete(k); return; } this.got(k, m); }); worker().postMessage({ k: id, c0, w, rows, lake, sea: H.sea, fol: 0.5, cr: H.cr() }); this.stat.askMax = Math.max(this.stat.askMax | 0, Date.now() - t0); }
  got(k, m) { const t0 = Date.now();
    // (only what lies under this stretch's own columns, and what belongs with it: those are whole in what was worked out, so the next stretch finds the very same)
    const by = new Map(m.nodes.map(n => [n.id, n])), mk = (id) => { const q = by.get(id), key = q.c + ',' + q.z + ',' + q.y; let n = this.nodes.get(key); if (n) return n;
      n = { hol: true, key, k, c: q.c, z: q.z, y: q.y, bot: q.bot, area: q.area, cap: q.area.reduce((a, b) => a + b, 0), c0: q.c0, c1: q.c1, ch: null, up: null, vol: 0, off: 0, flow: 0, deep: 1e9, wide: false }; this.nodes.set(key, n);
      if (q.ch) { n.ch = q.ch.map(mk); for (const c of n.ch) c.up = n; } const v = this.saved.get(key); if (v !== undefined) { n.vol = Math.max(0, Math.min(n.cap, v)); this.saved.delete(key); } n.off = level(n) - n.y; return n; };
    const top = (id) => { let q = by.get(id); while (q.up >= 0) q = by.get(q.up); return q.id; }, F = new Array(RW); for (let x = 0; x < RW; x++) { const id = m.front[RW + x]; if (id < 0) { F[x] = null; continue; } mk(top(id)); F[x] = mk(id); }
    this.reg.set(k, F); this.stat.regions++; this.stat.ms = m.ms; this.stat.msMax = Math.max(this.stat.msMax, m.ms); const R = new Set(F.filter(Boolean).map(rootOf)); for (const r of R) if (total(r) > 0) { this.tell(r, true); this.h.wake(r.c0, r.y - 1, r.c1, r.bot + 1); }
    this.stat.gotMax = Math.max(this.stat.gotMax | 0, Date.now() - t0); }
  // the water a column's own ground lies in or would run to: a hollow, null (open: it runs away), undefined (not known yet; asked for with `need`)
  at(c, need) { if (!this.on) return null; const k = Math.floor(c / RW), F = this.reg.get(k); if (!F) { if (need && F === undefined) this.ask(k); return undefined; } const n = F[c - k * RW]; return n ? this.active(n, c) : null; }
  active(n, c) {
    while (n.ch && !n.ch.every(full)) { const L = n.ch.filter(q => !full(q)); n = c === undefined ? L[0] : L.reduce((a, b) => gap(b, c) < gap(a, c) ? b : a); }
    while (n.up && full(n) && n.up.ch.every(full)) n = n.up; return n; }
  has(n) { return total(n); }
  add(n, v) { for (let i = 0; i < 200 && v > EPS; i++) { n = this.active(n); const d = Math.min(v, n.cap - n.vol); if (d > 0) { n.vol += d; v -= d; this.mark(n); } if (v <= EPS) return; if (!n.up) break; const s = n.up.ch.find(q => !full(q)); n = s || n.up; } if (v > EPS) this.stat.lost += v; }
  take(n, v) { if (v <= EPS) return 0; const d = Math.min(v, n.vol); if (d > 0) { n.vol -= d; v -= d; this.mark(n); if (n.vol < EPS) n.vol = 0; } if (v <= EPS) return 0; if (!n.ch) return v; const s = n.ch.reduce((s, q) => s + total(q), 0); if (s <= EPS) return v; let left = 0; for (const [q, t] of n.ch.map(q => [q, total(q)])) left += this.take(q, v * t / s); return left; }
  mark(n) { this.dirty.add(n); (this.moved || (this.moved = new Set())).add(rootOf(n)); }
  // what went in and out since the last time (units of the front, `unit` a full cell): the new levels, told to the page, and the cells in front woken where a level moved
  settle(unit) {
    for (const n of this.flowing) { const f = n.flow / unit; n.flow = 0; if (f > 0) this.add(n, f); else if (f < 0) this.take(n, -f); } this.flowing.clear(); if (!this.moved) return;
    for (const r of this.moved) { const all = []; const walk = (n) => { all.push(n); if (n.ch) n.ch.forEach(walk); }; walk(r); for (const n of all) { const o = level(n) - n.y; if (o === n.off) continue; const a = n.y + Math.min(o, n.off), b = n.y + Math.max(o, n.off), mv = Math.floor((n.y + o) * unit) !== Math.floor((n.y + n.off) * unit); n.off = o; if (mv) this.h.wake(n.c0, Math.floor(a) - 1, n.c1, Math.floor(b) + 1); } this.tell(r); } this.moved = null;
  }
  // the waters of a hollow and those in it, for the page: [lowest cell: column, cells back, its level (row), its first and last column]
  bodies(r) { const o = [], go = (n) => { if (n.vol > EPS) { o.push([n.c, n.z, +(n.y + n.off).toFixed(3), n.c0, n.c1]); return; } if (n.ch) n.ch.forEach(go); }; go(r); return o; }
  tell(r, force) { const b = this.bodies(r), w = this.sent.get(r), same = !force && w && w.length === b.length && w.every((q, i) => q[0] === b[i][0] && q[1] === b[i][1] && Math.abs(q[2] - b[i][2]) < 0.02 && (q[2] === b[i][2] || b[i][2] % 1 !== 0)); if (same) return; if (b.length) this.sent.set(r, b); else this.sent.delete(r); this.h.send({ k: r.key, b }); }
  list(c0, c1) { const o = []; for (const [r, b] of this.sent) if (r.c1 >= c0 && r.c0 <= c1) o.push({ k: r.key, b }); return o; }
  save() { for (const n of this.dirty) this.h.save(n.key, n.k, n.vol); const k = this.dirty.size; this.dirty.clear(); return k; }
  // the rule switched: off = what is held runs out of the world (the front's drains as before), on = from nothing again
  set(on) { if (on === this.on) return; this.on = on; this.gen++; for (const n of this.nodes.values()) if (n.vol > 0) this.h.save(n.key, n.k, 0); for (const r of this.sent.keys()) this.h.send({ k: r.key, b: [] }); for (const r of this.saved.keys()) this.h.save(r, 0, 0); this.sent.clear(); this.saved.clear(); this.nodes.clear(); this.reg.clear(); this.flowing.clear(); this.dirty.clear(); this.moved = null; }
}
module.exports = { Hollows, level, full, total };
