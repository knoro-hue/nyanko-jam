// =========================================================
//  ステージデータと生成・検証（描画に依存しない）
//  ステージ形式：
//   { id, tier, slots, shape, vehicles:[{gx,gz,dir,size,color,cap?,special?}], passengers:[color...] }
// =========================================================
import { GRID, SIZES, NCOLORS, Game, footprint, cellsOf, inLot, scanPath, buildOcc } from './logic.js';

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

// ---------- 駐車場の形 ----------
export const SHAPES = [
  (u, v) => true,
  (u, v) => u * u + v * v < 1.05,
  (u, v) => { const X = u * 1.15, Y = -v * 1.2 + 0.25; const a = X * X + Y * Y - 1; return a * a * a - X * X * Y * Y * Y <= 0; },
  (u, v) => Math.abs(u) + Math.abs(v) < 1.25,
  (u, v) => !(Math.abs(u) < 0.28 && Math.abs(v) < 0.22),
];
function inShape(shape, x, z) { return SHAPES[shape](((x + 0.5) / GRID.w) * 2 - 1, ((z + 0.5) / GRID.h) * 2 - 1); }

// ---------- 出庫順（取り除くほど有利になるので貪欲法で完全に判定できる） ----------
export function exitOrder(vs, rnd) {
  const alive = vs.map(() => true), order = [];
  while (order.length < vs.length) {
    const occ = buildOcc(vs, (v, i) => alive[i]);
    const avail = [];
    vs.forEach((v, i) => { if (alive[i] && scanPath(v, occ, i).clear) avail.push(i); });
    if (!avail.length) return null;
    const pick = rnd ? [avail[Math.floor(rnd() * avail.length)]] : avail;
    for (const i of pick) { alive[i] = false; order.push(i); }
  }
  return order;
}

// ---------- 乗客の並び：クリアできる出庫順から作る ----------
export function buildPassengers(vs, order, window, rnd) {
  const q = [], active = [];
  let k = 0;
  while (k < order.length || active.length) {
    while (active.length < window && k < order.length) { const v = vs[order[k++]]; active.push({ v, left: v.cap || SIZES[v.size].cap }); }
    const a = active[Math.floor(rnd() * active.length)];
    const n = Math.min(a.left, 3 + Math.floor(rnd() * 6));
    for (let j = 0; j < n; j++) q.push(a.v.color);
    a.left -= n;
    if (!a.left) active.splice(active.indexOf(a), 1);
  }
  return q;
}

// ---------- 難易度 ----------
export function tierOf(n) { return n <= 4 ? '初級' : n <= 14 ? '中級' : '上級'; }
export function params(n) {
  if (n <= 4) return { count: 4 + n * 2, colors: Math.min(2 + Math.floor(n / 2), 3), slots: 5, window: 1, pL: 0, pM: 0.35, shape: 0, special: 0 };
  if (n <= 14) return { count: 12 + Math.floor((n - 4) * 1.2), colors: Math.min(3 + Math.floor((n - 5) / 3), 5), slots: n < 9 ? 5 : 4, window: n < 9 ? 2 : 3, pL: 0.08, pM: 0.4, shape: 1 + (n % 4), special: 0 };
  return { count: Math.min(24 + Math.floor((n - 15) / 2), 34), colors: n < 25 ? 5 : 6, slots: n < 25 ? 4 : 3, window: n < 25 ? 3 : 2, pL: 0.14, pM: 0.42, shape: n % 5, special: 1 + (n % 2) };
}

// ---------- 生成 ----------
function place(n, seed) {
  const rnd = rng(seed), P = params(n), vs = [];
  let occ = new Int16Array(GRID.w * GRID.h).fill(-1);
  const t0 = Date.now();
  const tryAdd = (strict) => {
    const r = rnd(), size = r < P.pL ? 'L' : r < P.pL + P.pM ? 'M' : 'S';
    let gx, gz, dir;
    if (vs.length && rnd() < 0.7) { // となりに並べて密集させる
      const o = vs[Math.floor(rnd() * vs.length)], fo = footprint(o);
      dir = rnd() < 0.65 ? o.dir : Math.floor(rnd() * 4);
      const f = footprint({ size, dir });
      const side = Math.floor(rnd() * 4);
      if (side === 0) { gx = o.gx + fo.w; gz = o.gz + Math.floor(rnd() * 3) - 1; }
      else if (side === 1) { gx = o.gx - f.w; gz = o.gz + Math.floor(rnd() * 3) - 1; }
      else if (side === 2) { gz = o.gz + fo.h; gx = o.gx + Math.floor(rnd() * 3) - 1; }
      else { gz = o.gz - f.h; gx = o.gx + Math.floor(rnd() * 3) - 1; }
    } else { dir = Math.floor(rnd() * 4); gx = Math.floor(rnd() * GRID.w); gz = Math.floor(rnd() * GRID.h); }
    const v = { gx, gz, dir, size };
    for (const [x, z] of cellsOf(v)) if (!inLot(x, z) || occ[z * GRID.w + x] >= 0 || !inShape(P.shape, x, z)) return;
    if (strict) { if (!scanPath(v, occ, -2).clear) return; vs.push(v); }
    else { vs.push(v); if (!exitOrder(vs, null)) { vs.pop(); return; } }
    for (const [x, z] of cellsOf(v)) occ[z * GRID.w + x] = vs.length - 1;
  };
  for (let t = 0; t < 3000 && vs.length < P.count; t++) tryAdd(true);
  for (let t = 0; t < 4000 && vs.length < P.count && Date.now() - t0 < 300; t++) tryAdd(false);
  // 色・特殊車両
  const palette = [...Array(NCOLORS).keys()].sort(() => rnd() - 0.5).slice(0, P.colors);
  vs.forEach((v, i) => { v.color = palette[i < palette.length ? i : Math.floor(rnd() * palette.length)]; });
  for (let s = 0; s < P.special && s < vs.length; s++) { const v = vs[Math.floor(rnd() * vs.length)]; if (!v.special) { v.special = true; v.cap = SIZES[v.size].cap + 8; } }
  const order = exitOrder(vs, rnd);
  return { id: n, tier: tierOf(n), slots: P.slots, shape: P.shape, vehicles: vs, passengers: buildPassengers(vs, order, P.window, rnd), solution: order };
}

// ---------- 手作りステージ（チュートリアル） ----------
// 1: 手前の車をどかすと奥の車が出られる、を覚える
const HANDMADE = {
  1: { slots: 5, vehicles: [
    { gx: 5, gz: 6, dir: 3, size: 'M', color: 0 },   // 上向き。これを先に出すと…
    { gx: 5, gz: 10, dir: 3, size: 'M', color: 1 },  // …この車も出られる
    { gx: 10, gz: 9, dir: 2, size: 'S', color: 1 },  // 左向き。上の2台に塞がれている
    { gx: 11, gz: 13, dir: 1, size: 'S', color: 0 }, // 下向き。すぐ出られる
  ] },
};

// ---------- 検証：実際にルールどおり遊ばせて最後までクリアできるか ----------
export function verify(stage, policy = 'solution', seed = 1) {
  const g = new Game(stage), order = (stage.solution || []).slice(), pend = [], rnd = rng(seed);
  let t = 0;
  while (t < 3000) {
    t += 0.05;
    for (const e of g.update(0.05)) if (e.type === 'board') pend.push([e.id, t + 0.4]);
    for (let i = pend.length - 1; i >= 0; i--) if (pend[i][1] <= t) { const id = pend[i][0]; pend.splice(i, 1); if (g.boarded(id)) { g.depart(id); g.departed(id); } }
    if (g.freeSlot() >= 0) {
      let id = null;
      const exitable = g.vehicles.filter(v => g.canExit(v.id));
      if (policy === 'solution') { while (order.length && g.vehicles[order[0]].state !== 'board') order.shift(); if (order.length && g.canExit(order[0])) id = order[0]; }
      else if (policy === 'random') { if (exitable.length) id = exitable[Math.floor(rnd() * exitable.length)].id; }
      else { const ring = new Set([...g.ring].filter(c => c >= 0)); exitable.sort((a, b) => (ring.has(b.color) ? 1 : 0) - (ring.has(a.color) ? 1 : 0)); if (exitable.length) id = exitable[0].id; }
      if (id != null && g.tap(id).type === 'go') g.arrived(id);
    }
    const st = g.status();
    if (st !== 'playing') return { result: st, time: t, boarded: g.qi, total: g.total };
  }
  return { result: 'timeout', boarded: g.qi, total: g.total };
}

// ---------- ステージ取得 ----------
const cache = new Map();
export function getStage(n) {
  if (cache.has(n)) return cache.get(n);
  let st;
  if (HANDMADE[n]) {
    const h = HANDMADE[n], vs = h.vehicles.map(v => ({ ...v })), rnd = rng(n * 31 + 7), order = exitOrder(vs, rnd);
    st = { id: n, tier: tierOf(n), slots: h.slots, shape: 0, vehicles: vs, passengers: buildPassengers(vs, order, 1, rnd), solution: order };
  } else {
    for (let k = 0; k < 20; k++) { // 生成→検証。クリアできない盤面は作り直す
      st = place(n, n * 7919 + 101 + k * 104729);
      if (st.vehicles.length >= 3 && verify(st).result === 'clear') break;
      st = null;
    }
  }
  cache.set(n, st);
  return st;
}
