// =========================================================
//  にゃんこ渋滞フィーバー：ゲームロジック（描画に依存しない）
//  座標系：x=右, z=下（手前）。角度 ang は (cos,sin)=(x,z) 方向。
// =========================================================

export const PLAZA = { hx: 4.75, hz: 5.15 };          // 盤面（広場）の半サイズ
export const RING = { hx: 5.45, top: -6.15, bottom: 5.85 }; // 周回道路の中心線
export const MAX_SLOTS = 7, VIP = 7, BASE_SLOTS = 4;

// ---------- 乗客のループ（中央でグルグル回る） ----------
// 中心線は角丸の楕円（スタジアム形）。u=0 は上の直線の左端、時計回りに増える。
export const LOOP = { cx: 0, cz: -11.25, hx: 1.6, r: 1.0, lanes: 2, laneW: 0.3, sp: 0.34, speed: 8 };
LOOP.P = 4 * LOOP.hx + 2 * Math.PI * LOOP.r;
LOOP.N = Math.floor(LOOP.P / LOOP.sp);
LOOP.gateU = 3 * LOOP.hx + Math.PI * LOOP.r;          // 下の直線の中央（駐車場の正面）
LOOP.entryL = LOOP.hx - 1.1;                         // 左上から合流
LOOP.entryR = LOOP.hx + 1.1;                         // 右上から合流
export function loopPoint(u) {
  const { cx, cz, hx, r, P } = LOOP;
  u = ((u % P) + P) % P;
  const top = cz - r, bot = cz + r;
  if (u < 2 * hx) return { x: -hx + u, z: top, tx: 1, tz: 0 };
  u -= 2 * hx;
  if (u < Math.PI * r) { const a = u / r; return { x: hx + Math.sin(a) * r, z: cz - Math.cos(a) * r, tx: Math.cos(a), tz: Math.sin(a) }; }
  u -= Math.PI * r;
  if (u < 2 * hx) return { x: hx - u, z: bot, tx: -1, tz: 0 };
  u -= 2 * hx;
  const a = u / r; return { x: -hx - Math.sin(a) * r, z: cz + Math.cos(a) * r, tx: -Math.cos(a), tz: -Math.sin(a) };
}

export const SIZES = {
  S: { len: 1.42, wid: 0.90, cap: 8 },
  M: { len: 1.82, wid: 0.94, cap: 12 },
  L: { len: 2.36, wid: 0.98, cap: 20 },
};
export const NCOLORS = 8;

// ---------- 乱数 ----------
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

// ---------- 2D 有向矩形（OBB） ----------
export function obb(x, z, ang, hl, hw) {
  const c = Math.cos(ang), s = Math.sin(ang);
  return { x, z, ax: [c, s], ay: [-s, c], hl, hw };
}
export function vehicleOBB(v, advance = 0, pad = 0) {
  return obb(v.x + Math.cos(v.ang) * advance, v.z + Math.sin(v.ang) * advance, v.ang, v.len / 2 + pad, v.wid / 2 + pad);
}
export function overlap(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  for (const ax of [a.ax, a.ay, b.ax, b.ay]) {
    const ra = a.hl * Math.abs(a.ax[0] * ax[0] + a.ax[1] * ax[1]) + a.hw * Math.abs(a.ay[0] * ax[0] + a.ay[1] * ax[1]);
    const rb = b.hl * Math.abs(b.ax[0] * ax[0] + b.ax[1] * ax[1]) + b.hw * Math.abs(b.ay[0] * ax[0] + b.ay[1] * ax[1]);
    if (Math.abs(dx * ax[0] + dz * ax[1]) > ra + rb) return false;
  }
  return true;
}
// 進行方向へ伸ばした帯（スイープ領域）
const SWEEP = 30;
function sweepOBB(v) {
  return obb(v.x + Math.cos(v.ang) * SWEEP / 2, v.z + Math.sin(v.ang) * SWEEP / 2, v.ang, v.len / 2 + SWEEP / 2, v.wid / 2 - 0.03);
}
function inOBB(o, x, z, pad = 0) {
  const dx = x - o.x, dz = z - o.z;
  return Math.abs(dx * o.ax[0] + dz * o.ax[1]) <= o.hl + pad && Math.abs(dx * o.ay[0] + dz * o.ay[1]) <= o.hw + pad;
}

export function isClear(v, others) {
  const sw = sweepOBB(v);
  for (const o of others) if (o !== v && overlap(sw, vehicleOBB(o))) return false;
  return true;
}
// 進路チェック：clear=true なら盤外まで出られる。false なら当たるまでの距離と相手
export function probe(v, others) {
  const sw = sweepOBB(v);
  const hits = others.filter(o => o !== v && overlap(sw, vehicleOBB(o)));
  if (!hits.length) return { clear: true };
  let s = 0;
  const step = 0.03;
  while (s < SWEEP) {
    const box = vehicleOBB(v, s + step);
    const h = hits.find(o => overlap(box, vehicleOBB(o)));
    if (h) return { clear: false, dist: s, blocker: h.id };
    s += step;
  }
  return { clear: true };
}

// ---------- 盤面の形 ----------
export const SHAPES = [
  { name: 'しかく', f: (u, v) => Math.abs(u) < 0.98 && Math.abs(v) < 0.98 },
  { name: 'まる', f: (u, v) => u * u + v * v < 1.0 },
  { name: 'ハート', f: (u, v) => { const X = u * 1.15, Y = -v * 1.2 + 0.25; const a = X * X + Y * Y - 1; return a * a * a - X * X * Y * Y * Y <= 0; } },
  { name: 'ひしがた', f: (u, v) => Math.abs(u) + Math.abs(v) < 1.22 },
  { name: 'ねこ', f: (u, v) => (u * u + (v - 0.15) * (v - 0.15) / 0.72 < 0.95) || (v < -0.3 && Math.abs(u) > 0.3 && Math.abs(u) < 0.95 && (v + 1.05) > Math.abs(Math.abs(u) - 0.62) * 2.3) },
  { name: 'しずく', f: (u, v) => { const r = (v + 1) / 2; return v > -0.98 && Math.abs(u) < Math.sin(r * Math.PI * 0.9) * 0.98; } },
];
function inShape(shape, x, z) { return SHAPES[shape].f(x / PLAZA.hx, z / PLAZA.hz); }

// ---------- 脱出順（貪欲法：取り除くほど有利になるので貪欲で完全） ----------
export function exitOrder(vs, rnd) {
  let alive = vs.slice();
  const order = [];
  while (alive.length) {
    const avail = alive.filter(v => isClear(v, alive));
    if (!avail.length) return null;
    const pick = rnd ? [avail[Math.floor(rnd() * avail.length)]] : avail;
    for (const p of pick) order.push(p.id);
    alive = alive.filter(v => !pick.includes(v));
  }
  return order;
}

// ---------- 難易度 ----------
export function levelParams(lv) {
  return {
    count: Math.min(Math.round(6 + lv * 2.3), 58),
    colors: Math.min(3 + Math.floor((lv - 1) / 2), NCOLORS),
    dirs: lv <= 3 ? 4 : 8,
    window: lv <= 2 ? 1 : lv <= 6 ? 2 : 3,
    pL: lv < 5 ? 0 : Math.min(0.06 + lv * 0.004, 0.16),
    pM: 0.4,
    attempts: 2500 + lv * 120,
  };
}
export function difficultyLabel(lv) { return lv <= 5 ? '初級' : lv <= 15 ? '中級' : '上級'; }

// ---------- ステージ生成（必ずクリア可能） ----------
// 「新しく置く車の進路が、既に置いた車と交差しない」ことを条件に置いていく。
// → 最後に置いた車から順に必ず出られる（置いた順の逆が解）。
export function generateLevel(lv) {
  const rnd = rng(lv * 7919 + 101);
  const P = levelParams(lv);
  const shape = lv <= 2 ? 0 : 1 + Math.floor(rnd() * (SHAPES.length - 1));
  const vs = [];
  const margin = 0.07;
  const t0 = Date.now();
  const tryAdd = (strict) => {
    const r = rnd();
    const size = r < P.pL ? 'L' : r < P.pL + P.pM ? 'M' : 'S';
    const S = SIZES[size];
    let x, z, ang;
    if (vs.length && rnd() < 0.65) { // 既存の車のとなりに並べて密集させる
      const o = vs[Math.floor(rnd() * vs.length)];
      ang = rnd() < 0.7 ? o.ang : Math.floor(rnd() * P.dirs) * (Math.PI * 2 / P.dirs);
      const c = Math.cos(o.ang), sn = Math.sin(o.ang);
      if (rnd() < 0.6) { const d = (o.wid / 2 + S.wid / 2 + margin + 0.02) * (rnd() < 0.5 ? -1 : 1), j = (rnd() - 0.5) * 0.5; x = o.x - sn * d + c * j; z = o.z + c * d + sn * j; }
      else { const d = (o.len / 2 + S.len / 2 + margin + 0.02) * (rnd() < 0.5 ? -1 : 1); x = o.x + c * d; z = o.z + sn * d; }
    } else {
      ang = Math.floor(rnd() * P.dirs) * (Math.PI * 2 / P.dirs);
      x = (rnd() * 2 - 1) * PLAZA.hx; z = (rnd() * 2 - 1) * PLAZA.hz;
    }
    const v = { id: vs.length, x, z, ang, size, len: S.len, wid: S.wid, cap: S.cap };
    const box = vehicleOBB(v);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const cx = box.x + box.ax[0] * box.hl * sx + box.ay[0] * box.hw * sz;
      const cz = box.z + box.ax[1] * box.hl * sx + box.ay[1] * box.hw * sz;
      if (!inShape(shape, cx, cz) || Math.abs(cx) > PLAZA.hx || Math.abs(cz) > PLAZA.hz) return;
    }
    const padBox = vehicleOBB(v, 0, margin);
    if (vs.some(o => overlap(padBox, vehicleOBB(o)))) return;
    if (strict) { if (!isClear(v, vs)) return; }
    else { vs.push(v); if (!exitOrder(vs, null)) vs.pop(); return; }
    vs.push(v);
  };
  // 1) 速い方法でまず埋める  2) 全体の解けるかチェック付きで隙間を埋めて渋滞を濃くする
  for (let t = 0; t < P.attempts && vs.length < P.count; t++) tryAdd(true);
  for (let t = 0; t < P.attempts * 2 && vs.length < P.count && Date.now() - t0 < 350; t++) tryAdd(false);
  vs.forEach((v, i) => v.id = i);
  // 色
  const palette = [...Array(NCOLORS).keys()].sort(() => rnd() - 0.5).slice(0, P.colors);
  vs.forEach((v, i) => { v.color = palette[i < palette.length ? i : Math.floor(rnd() * palette.length)]; });
  // 乗客の列：クリアできる脱出順から作る
  const order = exitOrder(vs, rnd);
  const queue = [], active = [];
  let k = 0;
  while (k < order.length || active.length) {
    while (active.length < P.window && k < order.length) { const v = vs[order[k++]]; active.push({ v, left: v.cap }); }
    const a = active[Math.floor(rnd() * active.length)];
    const n = Math.min(a.left, 3 + Math.floor(rnd() * 7));
    for (let j = 0; j < n; j++) queue.push(a.v.color);
    a.left -= n;
    if (!a.left) active.splice(active.indexOf(a), 1);
  }
  return { lv, shape, vehicles: vs, queue, solution: order };
}

// ---------- ゲーム状態 ----------
// 車の状態：board → exiting（駐車場へ走行中。left=true で盤面を出た）→ parked → departing → gone
// 乗客：左の待機列 → (左が空になったら右の待機列) → ループに合流してグルグル回る
//       → ゲート（駐車場の正面）を通る時、同じ色で空きのある駐車中の車があれば降りて乗りに行く
export class Game {
  constructor(data) {
    this.lv = data.lv;
    this.shape = data.shape;
    this.vehicles = data.vehicles.map(v => ({ ...v, state: 'board', left: false, slot: -1, count: 0, incoming: 0 }));
    this.queue = data.queue.slice();           // 待機列全体（前半＝左の列、後半＝右の列）
    this.split = Math.ceil(this.queue.length / 2);
    this.feed = 0;                             // 次にループへ入る待機列の位置
    this.qi = 0;                               // 乗車が決まった人数
    this.slots = Array(8).fill(-1);
    this.open = BASE_SLOTS;
    this.itemsUsed = false;
    const K = LOOP.lanes, N = LOOP.N;
    this.ring = new Int8Array(K * N).fill(-1);  // セル(lane*N+k) の色
    this.offset = 0;                           // ループの回転量（セル単位）
    // 開始時にループを7割ほど埋めておく
    const entryCell = this.cellAt(LOOP.entryL / LOOP.sp);
    const fill = Math.min(this.split, Math.floor(K * N * 0.6));
    for (let i = 0; i < fill; i++) {
      const k = ((entryCell - 1 - Math.floor(i / K)) % N + N) % N, lane = i % K;
      this.ring[lane * N + k] = this.queue[this.feed++];
    }
  }
  cellAt(uCells) { const N = LOOP.N; return ((Math.round(uCells - this.offset) % N) + N) % N; }
  get total() { return this.queue.length; }
  get feeding() { return this.feed < this.split ? 'L' : this.feed < this.queue.length ? 'R' : null; }
  obstacles() { return this.vehicles.filter(v => v.state === 'board' || (v.state === 'exiting' && !v.left)); }
  vehicleAt(x, z) {
    let best = null, bd = 1e9;
    for (const v of this.vehicles) {
      if (v.state !== 'board') continue;
      if (!inOBB(vehicleOBB(v), x, z, 0.18)) continue;
      const d = Math.hypot(v.x - x, v.z - z);
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }
  freeSlot() { for (let s = 0; s < this.open; s++) if (this.slots[s] < 0) return s; return -1; }
  tap(id) {
    const v = this.vehicles[id];
    if (!v || v.state !== 'board') return { type: 'busy' };
    const p = probe(v, this.obstacles());
    if (!p.clear) return { type: 'blocked', dist: p.dist, blocker: p.blocker };
    const s = this.freeSlot();
    if (s < 0) return { type: 'nolot' };
    v.state = 'exiting'; v.slot = s; this.slots[s] = id;
    return { type: 'go', slot: s };
  }
  canLift() { return this.slots[VIP] < 0 || this.freeSlot() >= 0; }
  lift(id) {
    const v = this.vehicles[id];
    if (!v || v.state !== 'board') return null;
    const s = this.slots[VIP] < 0 ? VIP : this.freeSlot();
    if (s < 0) return null;
    v.state = 'exiting'; v.left = true; v.slot = s; this.slots[s] = id;
    this.itemsUsed = true;
    return { type: 'go', slot: s };
  }
  leftBoard(id) { this.vehicles[id].left = true; }
  arrived(id) { const v = this.vehicles[id]; v.state = 'parked'; v.left = true; }
  seatFor(color) {
    for (let s = 0; s < 8; s++) {
      const id = this.slots[s]; if (id < 0) continue;
      const v = this.vehicles[id];
      if (v.state === 'parked' && v.color === color && v.count + v.incoming < v.cap) return v;
    }
    return null;
  }
  // ループを回す。ゲートを通過した乗客の乗車・待機列からの合流をイベントで返す
  update(dt) {
    const K = LOOP.lanes, N = LOOP.N, ev = [];
    const step = LOOP.speed * dt, o0 = this.offset;
    this.offset = (this.offset + step) % N;
    const crossed = (k, gCells) => ((((gCells - (k + o0)) % N) + N) % N) < step;
    const g = LOOP.gateU / LOOP.sp;
    const feedSide = this.feeding, e = (feedSide === 'R' ? LOOP.entryR : LOOP.entryL) / LOOP.sp;
    for (let k = 0; k < N; k++) {
      if (crossed(k, g)) for (let lane = 0; lane < K; lane++) {
        const c = this.ring[lane * N + k]; if (c < 0) continue;
        const v = this.seatFor(c);
        if (v) { v.incoming++; this.qi++; this.ring[lane * N + k] = -1; ev.push({ type: 'board', id: v.id, color: c, lane, u: g * LOOP.sp }); }
      }
      if (feedSide && crossed(k, e)) for (let lane = 0; lane < K; lane++) {
        if (this.ring[lane * N + k] >= 0 || this.feed >= this.queue.length) continue;
        if (this.feeding !== feedSide) break;
        this.ring[lane * N + k] = this.queue[this.feed++];
        ev.push({ type: 'enter', side: feedSide });
      }
    }
    return ev;
  }
  boarded(id) { const v = this.vehicles[id]; v.incoming--; v.count++; return v.count >= v.cap; }
  depart(id) { this.vehicles[id].state = 'departing'; }
  departed(id) { const v = this.vehicles[id]; v.state = 'gone'; this.slots[v.slot] = -1; }
  addSlot() { if (this.open >= MAX_SLOTS) return false; this.open++; return true; }
  shuffleColors(rnd = Math.random) {
    const board = this.vehicles.filter(v => v.state === 'board');
    if (board.length < 2) return [];
    const changed = [];
    for (const cap of [8, 12, 20]) {
      const g = board.filter(v => v.cap === cap);
      const cols = g.map(v => v.color);
      for (let i = cols.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [cols[i], cols[j]] = [cols[j], cols[i]]; }
      g.forEach((v, i) => { if (v.color !== cols[i]) changed.push(v.id); v.color = cols[i]; });
    }
    return changed;
  }
  ringCount() { let n = 0; for (const c of this.ring) if (c >= 0) n++; return n; }
  busy() {
    return this.vehicles.some(v => v.state === 'exiting' || v.state === 'departing' || v.incoming > 0 || (v.state === 'parked' && v.count >= v.cap));
  }
  status() {
    if (this.qi >= this.queue.length && this.vehicles.every(v => v.state === 'gone')) return 'win';
    if (this.busy() || this.freeSlot() >= 0) return 'playing';
    // 駐車場が満杯：これから乗れる猫（ループ内＋空きセル分だけ合流できる待機列）がいるか
    const parked = new Set();
    for (let s = 0; s < 8; s++) { const id = this.slots[s]; if (id >= 0) { const v = this.vehicles[id]; if (v.count + v.incoming < v.cap) parked.add(v.color); } }
    for (const c of this.ring) if (c >= 0 && parked.has(c)) return 'playing';
    const space = this.ring.length - this.ringCount();
    for (let i = this.feed; i < Math.min(this.queue.length, this.feed + space); i++) if (parked.has(this.queue[i])) return 'playing';
    return 'fail';
  }
  progress() { return this.queue.length ? this.qi / this.queue.length : 0; }
}
