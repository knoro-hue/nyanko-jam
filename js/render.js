// =========================================================
//  3D描画・演出（Three.js）  ゲームルールは logic.js 側
// =========================================================
import * as THREE from '../lib/three.bundle.js';
import { LOT as PLAZA, RING, VIP, SIZES, LOOP, loopPoint, GRID } from './logic.js';
const { RoundedBoxGeometry, RoomEnvironment, mergeGeometries } = THREE;

export const COLORS = [
  { body: '#ffa6cb', dark: '#e0578f', name: 'ピンク' },
  { body: '#8db9ff', dark: '#3f78e0', name: 'ブルー' },
  { body: '#ffe07a', dark: '#e0a91f', name: 'イエロー' },
  { body: '#8fe3a0', dark: '#38a556', name: 'グリーン' },
  { body: '#ffbb73', dark: '#e57a26', name: 'オレンジ' },
  { body: '#c7a8ff', dark: '#8559e6', name: 'パープル' },
];

// ---------- 配置定数 ----------
export const SLOT_Z = -8.0, SLOT_DX = 1.18, SLOT_LEN = 2.5;
export const slotX = i => ((i === VIP ? 0 : i + 1) - 3.5) * SLOT_DX;
const FEED_LANES = 3, FEED_W = 0.28, FEED_SP = 0.29, FEED_TOP = -13.35, FEED_X = 4.05, FEED_BOTTOM = -10.35;
const headingRot = ang => -ang; // (cos,sin)=(x,z) 方向 → three の rotation.y

// ---------- 基本 ----------
let renderer, scene, camera, cv;
const M = {};
// アニメ調（トゥーン陰影＋輪郭線）
const GRAD = (() => { const d = new Uint8Array([110, 110, 110, 255, 190, 190, 190, 255, 255, 255, 255, 255]); const t = new THREE.DataTexture(d, 3, 1); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();
const mat = (color, o = {}) => { const { roughness, metalness, ...rest } = o; return new THREE.MeshToonMaterial(Object.assign({ color, gradientMap: GRAD }, rest)); };
const OUTLINE = new THREE.MeshBasicMaterial({ color: 0x5a3d30, side: THREE.BackSide });
function outlineGeo(g, t) { const o = g.clone(); const p = o.attributes.position, n = o.attributes.normal; for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + n.getX(i) * t, p.getY(i) + n.getY(i) * t, p.getZ(i) + n.getZ(i) * t); return o; }
const noColor = g => { const c = g.clone(); c.deleteAttribute('color'); return c; };
const SPH = new THREE.SphereGeometry(1, 24, 16);
function part(geo, { p = [0, 0, 0], s = [1, 1, 1], r = [0, 0, 0] } = {}, color) {
  let g = geo.clone();
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(...s)));
  g = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal'].includes(k)) g.deleteAttribute(k);
  if (color !== undefined) {
    const c = new THREE.Color(color), n = g.attributes.position.count, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  }
  return g;
}
const merge = a => mergeGeometries(a);

// ---------- 猫型の車 ----------
function arrowShape(a) {
  const sh = new THREE.Shape();
  sh.moveTo(a, 0); sh.lineTo(0, a * 0.9); sh.lineTo(0, a * 0.38); sh.lineTo(-a, a * 0.38); sh.lineTo(-a, -a * 0.38); sh.lineTo(0, -a * 0.38); sh.lineTo(0, -a * 0.9); sh.closePath();
  return sh;
}
function buildVehicleGeo(size) {
  const len = SIZES[size].len * GRID.cell - 0.08, wid = 0.92;
  const hl = len / 2, hw = wid / 2;
  const body = [], dark = [], neu = [];
  const GLASS = 0x8fd3ff, WHITE = 0xffffff, BLACK = 0x2a1d17, PINK = 0xff8fab, TIRE = 0x3b3640;
  // タイヤ
  const tire = new THREE.CylinderGeometry(0.16, 0.16, 0.12, 20);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) neu.push(part(tire, { p: [sx * (hl - 0.28), 0.16, sz * (hw - 0.04)], r: [Math.PI / 2, 0, 0] }, TIRE));
  // 車体・バンパー
  body.push(part(new RoundedBoxGeometry(len, 0.4, wid, 3, 0.13), { p: [0, 0.38, 0] }));
  dark.push(part(new RoundedBoxGeometry(len + 0.05, 0.11, wid + 0.03, 2, 0.05), { p: [0, 0.2, 0] }));
  // 客室・窓・屋根
  body.push(part(new RoundedBoxGeometry(len * 0.9, 0.34, wid * 0.9, 3, 0.12), { p: [-0.03, 0.7, 0] }));
  neu.push(part(new RoundedBoxGeometry(len * 0.74, 0.2, wid * 0.94, 2, 0.06), { p: [-0.06, 0.71, 0] }, GLASS));
  body.push(part(new RoundedBoxGeometry(len * 0.93, 0.1, wid * 0.93, 2, 0.05), { p: [-0.03, 0.89, 0] }));
  // 屋根のしま
  for (let x = -hl + 0.3; x < hl - 0.75; x += 0.28) dark.push(part(SPH, { p: [x, 0.94, 0], s: [0.06, 0.02, wid * 0.32] }));
  const wh = new THREE.CylinderGeometry(0.007, 0.007, 0.22, 4);
  // ヘッドライト・グリル
  for (const z of [-1, 1]) neu.push(part(SPH, { p: [hl - 0.01, 0.42, z * (hw - 0.16)], s: [0.05, 0.07, 0.09] }, 0xfff3b0));
  dark.push(part(new RoundedBoxGeometry(0.04, 0.1, wid * 0.4, 1, 0.02), { p: [hl + 0.0, 0.34, 0] }));
  // 屋根から顔を出す運転手ねこ（大きな頭・うるうる目・白い口元）
  const hx = hl - 0.42, hy = 1.08, R = 0.36;
  body.push(part(SPH, { p: [hx, hy, 0], s: [R * 0.95, R * 0.86, R * 1.08] }));
  neu.push(part(SPH, { p: [hx + 0.13, hy - 0.11, 0], s: [R * 0.72, R * 0.5, R * 0.86] }, WHITE));   // 白い口まわり
  const cone = new THREE.ConeGeometry(0.15, 0.3, 20);
  for (const z of [-1, 1]) {
    body.push(part(cone, { p: [hx - 0.06, hy + 0.28, z * 0.21], r: [z * 0.42, 0, -0.18] }));
    neu.push(part(cone, { p: [hx - 0.01, hy + 0.26, z * 0.2], r: [z * 0.42, 0, -0.18], s: [0.6, 0.72, 0.4] }, PINK));
    neu.push(part(SPH, { p: [hx + 0.28, hy + 0.05, z * 0.145], s: [0.05, 0.115, 0.088] }, BLACK));       // 大きな目
    neu.push(part(SPH, { p: [hx + 0.315, hy + 0.1, z * 0.125], s: [0.02, 0.034, 0.028] }, WHITE));       // ハイライト
    neu.push(part(SPH, { p: [hx + 0.32, hy - 0.005, z * 0.165], s: [0.01, 0.015, 0.013] }, WHITE));
    neu.push(part(SPH, { p: [hx + 0.24, hy - 0.08, z * 0.26], s: [0.03, 0.035, 0.065] }, PINK));         // ほっぺ
    for (const a of [-0.25, 0.15]) neu.push(part(wh, { p: [hx + 0.3, hy - 0.11 + a * 0.12, z * 0.24], r: [Math.PI / 2 + z * a, 0, 0] }, BLACK));
  }
  neu.push(part(SPH, { p: [hx + 0.36, hy - 0.06, 0], s: [0.028, 0.022, 0.036] }, PINK));                 // 鼻
  for (const z of [-0.08, 0, 0.08]) dark.push(part(SPH, { p: [hx + 0.0, hy + 0.3, z], s: [0.11, 0.022, 0.026] })); // おでこのしま
  for (const z of [-1, 1]) neu.push(part(SPH, { p: [hx + 0.3, 0.95, z * 0.15], s: [0.09, 0.05, 0.075] }, WHITE));   // 前足
  // しっぽ
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(-hl + 0.05, 0.55, 0), new THREE.Vector3(-hl - 0.18, 0.62, 0), new THREE.Vector3(-hl - 0.2, 0.95, 0.05), new THREE.Vector3(-hl - 0.05, 1.12, 0.12)]);
  dark.push(part(new THREE.TubeGeometry(curve, 16, 0.065, 10, false)));
  // 屋根の矢印
  const a = Math.min(0.3, len * 0.17);
  const arrow = part(new THREE.ExtrudeGeometry(arrowShape(a), { depth: 0.025, bevelEnabled: false }), { p: [-0.3 - (len - 1.25) * 0.3, 0.945, 0], r: [-Math.PI / 2, 0, 0] });
  const out = outlineGeo(merge([...body, ...dark, ...neu.map(noColor)]), 0.024);
  return { body: merge(body), dark: merge(dark), neu: merge(neu), out, arrow, len, wid };
}

// ---------- 乗客（小さな猫） ----------
function buildPassengerGeo() { // 二頭身のころんとした猫
  const col = [], dark = [], neu = [];
  const W = 0xffffff, B = 0x2a1d17, P = 0xff9fb5;
  col.push(part(SPH, { p: [-0.03, 0.13, 0], s: [0.15, 0.13, 0.135] }));          // からだ
  col.push(part(SPH, { p: [0.07, 0.31, 0], s: [0.15, 0.135, 0.165] }));          // 大きな頭
  const cone = new THREE.ConeGeometry(0.058, 0.11, 12);
  for (const z of [-1, 1]) {
    col.push(part(cone, { p: [0.04, 0.43, z * 0.088], r: [z * 0.45, 0, -0.15] }));
    neu.push(part(cone, { p: [0.055, 0.42, z * 0.083], r: [z * 0.45, 0, -0.15], s: [0.55, 0.65, 0.4] }, P));
    neu.push(part(SPH, { p: [0.2, 0.32, z * 0.066], s: [0.018, 0.044, 0.034] }, B));        // 目
    neu.push(part(SPH, { p: [0.214, 0.338, z * 0.058], s: [0.008, 0.013, 0.011] }, W));     // ハイライト
    neu.push(part(SPH, { p: [0.17, 0.27, z * 0.035], s: [0.05, 0.035, 0.045] }, W));        // 口元
    neu.push(part(SPH, { p: [0.18, 0.285, z * 0.105], s: [0.012, 0.02, 0.032] }, P));       // ほっぺ
    neu.push(part(SPH, { p: [0.11, 0.025, z * 0.06], s: [0.05, 0.03, 0.042] }, W));         // 前足
  }
  neu.push(part(SPH, { p: [0.215, 0.29, 0], s: [0.012, 0.01, 0.016] }, P));                // 鼻
  neu.push(part(SPH, { p: [0.08, 0.13, 0], s: [0.075, 0.095, 0.1] }, W));                  // おなか
  col.push(part(new THREE.CapsuleGeometry(0.03, 0.14, 4, 8), { p: [-0.17, 0.2, 0.02], r: [0, 0, 0.5] })); // しっぽ
  for (const z of [-0.05, 0, 0.05]) dark.push(part(SPH, { p: [0.05, 0.445, z], s: [0.06, 0.015, 0.016] }));
  for (const x of [-0.1, -0.02]) dark.push(part(SPH, { p: [x, 0.25, 0], s: [0.025, 0.02, 0.12] }));
  dark.push(part(SPH, { p: [-0.21, 0.27, 0.02], s: [0.035, 0.035, 0.035] }));
  return { col: merge(col), dark: merge(dark), neu: merge(neu), out: outlineGeo(merge([...col, ...dark, ...neu.map(noColor)]), 0.012) };
}

// ---------- 乗客の列のコース ----------
// 待機列（左上・右上）のコース：先頭はループへの合流点
function feedPoly(side) {
  const sg = side === 'L' ? -1 : 1, ex = sg * (side === 'L' ? -LOOP.entryL + LOOP.hx : LOOP.entryR - LOOP.hx);
  const top = LOOP.cz - LOOP.r;
  return [[ex, top - LOOP.lanes * LOOP.laneW / 2 - 0.05], [ex, FEED_TOP], [sg * FEED_X, FEED_TOP], [sg * FEED_X, FEED_BOTTOM]];
}
const FEEDS = {};
for (const sd of ['L', 'R']) { const pl = feedPoly(sd); let L = 0; const seg = []; for (let i = 1; i < pl.length; i++) { const l = Math.hypot(pl[i][0] - pl[i - 1][0], pl[i][1] - pl[i - 1][1]); seg.push(l); L += l; } FEEDS[sd] = { pl, seg, L }; }
function feedPath(side, s) {
  const F = FEEDS[side]; s = Math.max(0, Math.min(F.L, s));
  for (let i = 0; i < F.seg.length; i++) { const A = F.pl[i], B = F.pl[i + 1], l = F.seg[i]; if (s <= l || i === F.seg.length - 1) { const u = Math.min(1, s / l); return { x: A[0] + (B[0] - A[0]) * u, z: A[1] + (B[1] - A[1]) * u, hx: (B[0] - A[0]) / l, hz: (B[1] - A[1]) / l }; } s -= l; }
}
const FEED_VISIBLE = Math.floor((FEEDS.L.L - 0.2) / FEED_SP) * FEED_LANES;
function hash(i) { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

// ---------- テキスト板 ----------
function labelTex(text, bg, fg, w = 128, h = 64, font = 36) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
  if (bg) { x.fillStyle = bg; x.beginPath(); x.roundRect(4, 4, w - 8, h - 8, (h - 8) / 2); x.fill(); x.strokeStyle = '#fff'; x.lineWidth = 5; x.stroke(); }
  x.fillStyle = fg; x.font = `900 ${font}px -apple-system,"Hiragino Sans",sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// =========================================================
export class View {
  constructor(canvas) {
    cv = canvas;
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x9fd68a);
    const pm = new THREE.PMREMGenerator(renderer);
    
    camera = new THREE.PerspectiveCamera(30, 1, 0.5, 200);
    scene.add(new THREE.HemisphereLight(0xfffaf0, 0xc9d8b8, 1.25));
    const sun = new THREE.DirectionalLight(0xfff4e6, 1.6);
    sun.position.set(-6, 14, 5); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02;
    Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 16, bottom: -16, near: 1, far: 45 });
    sun.target.position.set(0, 0, -4); scene.add(sun, sun.target);

    Object.assign(M, {
      neu: new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: GRAD }), out: OUTLINE,
      white: mat(0xffffff, { roughness: 0.6 }), black: mat(0x2a1d17, { roughness: 0.2 }),
      arrow: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x666666, roughness: 0.3 }), arrowOff: new THREE.MeshStandardMaterial({ color: 0x8b8f9c, roughness: 0.6 }), gold: mat(0xffc632, { roughness: 0.25, metalness: 0.3 }),
      plaza: mat(0xffffff, { roughness: 0.9 }), road: mat(0x8a93aa, { roughness: 0.85, side: THREE.DoubleSide }), line: mat(0xffffff, { roughness: 0.8 }),
      lot: mat(0x5d6476, { roughness: 0.9 }), slot: mat(0xffffff, { roughness: 0.6, side: THREE.DoubleSide }), slotLock: mat(0x69db7c, { roughness: 0.6, side: THREE.DoubleSide }), vip: mat(0xffc632, { roughness: 0.5, side: THREE.DoubleSide }),
      crowd: mat(0xf4e3cc, { roughness: 0.95 }), curb: mat(0xf4f1ea, { roughness: 0.7 }),
    });
    this.CM = COLORS.map(c => ({ body: mat(new THREE.Color(c.body)), dark: mat(new THREE.Color(c.dark), { roughness: 0.45 }) }));
    this.GEO = { S: buildVehicleGeo('S'), M: buildVehicleGeo('M'), L: buildVehicleGeo('L') };
    this.PG = buildPassengerGeo();
    this.buildWorld();
    this.vehicles = new Map();
    this.flying = [];
    this.walkPool = [];
    this.fx = [];
    this.time = 0;
    this.ray = new THREE.Raycaster();
    new ResizeObserver(() => this.fit()).observe(cv);
    this.fit();
  }

  // ---------- 背景 ----------
  buildWorld() {
    // 芝生
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), mat(0x9fd68a, { roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -0.05; ground.receiveShadow = true; scene.add(ground);
    // 道路（周回＋駐車場前）
    const W = 0.95;
    const rr = (hx, top, bot, r) => { const s = new THREE.Shape(); s.moveTo(-hx + r, top); s.lineTo(hx - r, top); s.quadraticCurveTo(hx, top, hx, top + r); s.lineTo(hx, bot - r); s.quadraticCurveTo(hx, bot, hx - r, bot); s.lineTo(-hx + r, bot); s.quadraticCurveTo(-hx, bot, -hx, bot - r); s.lineTo(-hx, top + r); s.quadraticCurveTo(-hx, top, -hx + r, top); return s; };
    const outer = rr(RING.hx + W / 2, RING.top - W / 2, RING.bottom + W / 2, 1.2);
    outer.holes.push(rr(RING.hx - W / 2, RING.top + W / 2, RING.bottom - W / 2, 0.7));
    const road = new THREE.Mesh(new THREE.ShapeGeometry(outer, 24), M.road); road.rotation.x = Math.PI / 2; road.position.y = 0.005; road.receiveShadow = true; scene.add(road);
    // 広場（タイル）
    const plaza = new THREE.Mesh(new RoundedBoxGeometry(PLAZA.hx * 2 + 0.6, 0.12, PLAZA.hz * 2 + 0.55, 3, 0.25), M.curb);
    plaza.position.y = 0.0; plaza.receiveShadow = true; scene.add(plaza);
    const tiles = [];
    for (let x = -PLAZA.hx; x < PLAZA.hx - 0.01; x += 1) for (let z = -PLAZA.hz; z < PLAZA.hz - 0.01; z += 1) tiles.push([x + 0.5, z + 0.5]);
    const tm = new THREE.InstancedMesh(new RoundedBoxGeometry(0.96, 0.04, 0.96, 1, 0.05), M.plaza, tiles.length);
    const mm = new THREE.Matrix4(), col = new THREE.Color();
    tiles.forEach(([x, z], i) => { mm.makeTranslation(x, 0.06, z); tm.setMatrixAt(i, mm); tm.setColorAt(i, col.set(((Math.floor(x + 10) + Math.floor(z + 10)) & 1) ? 0xeceaf1 : 0xdedce6)); });
    tm.receiveShadow = true; scene.add(tm);
    // 道路の白線（破線）
    const dash = new THREE.BoxGeometry(0.35, 0.01, 0.06);
    const dashes = [];
    for (let x = -RING.hx + 1; x <= RING.hx - 1; x += 0.7) { dashes.push([x, RING.top, 0]); dashes.push([x, RING.bottom, 0]); }
    for (let z = RING.top + 1; z <= RING.bottom - 1; z += 0.7) { dashes.push([RING.hx, z, Math.PI / 2]); dashes.push([-RING.hx, z, Math.PI / 2]); }
    const dm = new THREE.InstancedMesh(dash, M.line, dashes.length);
    const q = new THREE.Quaternion(), e = new THREE.Euler();
    dashes.forEach(([x, z, r], i) => { dm.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(x, 0.012, z), q.setFromEuler(e.set(0, r, 0)), new THREE.Vector3(1, 1, 1))); });
    scene.add(dm);
    // 街の飾り（木と猫の家）
    const trunk = mat(0xa9744f, { roughness: 0.9 }), leaf = mat(0x5cbf5a, { roughness: 0.7 }), leaf2 = mat(0x7fd36a, { roughness: 0.7 });
    const tree = (x, z, s) => { const g = new THREE.Group(); const t = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.4, 8), trunk); t.position.y = 0.2; const l = new THREE.Mesh(SPH, Math.random() < 0.5 ? leaf : leaf2); l.scale.set(0.42, 0.5, 0.42); l.position.y = 0.65; const l2 = new THREE.Mesh(SPH, leaf2); l2.scale.setScalar(0.28); l2.position.set(0.18, 0.95, 0.05); g.add(t, l, l2); g.traverse(m => { m.castShadow = true; }); g.position.set(x, 0, z); g.scale.setScalar(s); scene.add(g); };
    const house = (x, z, c) => { const g = new THREE.Group(); const b = new THREE.Mesh(new RoundedBoxGeometry(0.9, 0.6, 0.8, 2, 0.08), mat(0xfff4e0)); b.position.y = 0.3; const r = new THREE.Mesh(new THREE.ConeGeometry(0.75, 0.5, 4), mat(c)); r.position.y = 0.85; r.rotation.y = Math.PI / 4; const e1 = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.25, 12), mat(c)); e1.position.set(-0.22, 1.12, 0); const e2 = e1.clone(); e2.position.x = 0.22; const d = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.34, 0.04, 1, 0.05), mat(0x8b5a3c)); d.position.set(0, 0.2, 0.41); g.add(b, r, e1, e2, d); g.traverse(m => { m.castShadow = true; m.receiveShadow = true; }); g.position.set(x, 0, z); scene.add(g); };
    [[-4.6, 7.3, 1.1], [-2.8, 7.6, 0.9], [2.9, 7.5, 1], [4.7, 7.2, 1.2], [-6.3, 2, 0.9], [6.3, -1, 0.9], [6.4, 4.5, 1], [-6.4, -3.5, 1]].forEach(([x, z, s]) => tree(x, z, s));
    house(-1.0, 7.4, 0xff8a8a); house(0.9, 7.5, 0x74a9ff);
    // 駐車場（アスファルト＋白線の枠）
    const lot = new THREE.Mesh(new RoundedBoxGeometry(SLOT_DX * 8 + 0.7, 0.06, SLOT_LEN + 0.7, 2, 0.25), M.lot);
    lot.position.set(0, 0.0, SLOT_Z); lot.receiveShadow = true; scene.add(lot);
    const outline = (() => { const w = SLOT_DX - 0.2, h = SLOT_LEN - 0.2, t = 0.07, r = 0.16;
      const rr = (w, h, r) => { const sh = new THREE.Shape(); sh.moveTo(-w / 2 + r, -h / 2); sh.lineTo(w / 2 - r, -h / 2); sh.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r); sh.lineTo(w / 2, h / 2 - r); sh.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2); sh.lineTo(-w / 2 + r, h / 2); sh.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r); sh.lineTo(-w / 2, -h / 2 + r); sh.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2); return sh; };
      const o = rr(w, h, r); o.holes.push(rr(w - t * 2, h - t * 2, r - t)); return new THREE.ShapeGeometry(o, 8); })();
    this.slots = [];
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(outline, M.slot); m.rotation.x = -Math.PI / 2;
      m.position.set(slotX(i), 0.075, SLOT_Z); scene.add(m);
      const sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex(i === VIP ? '👑' : '+', null, i === VIP ? '#ffc632' : '#69db7c', 128, 128, i === VIP ? 70 : 96), depthWrite: false }));
      sign.scale.set(0.9, 0.9, 1); sign.position.set(slotX(i), 0.2, SLOT_Z); scene.add(sign);
      const badge = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false }));
      badge.scale.set(0.98, 0.49, 1); badge.position.set(slotX(i), 0.6, SLOT_Z + SLOT_LEN / 2 + 0.2); badge.renderOrder = 10; badge.visible = false; scene.add(badge);
      this.slots.push({ m, sign, badge, key: '' });
    }
    // 乗客エリア：タイルの広場、中央のループ（中島つき）、左右の待機列
    const cz0 = FEED_BOTTOM + 0.6, cz1 = FEED_TOP - 0.75;
    const cp = new THREE.Mesh(new RoundedBoxGeometry(SLOT_DX * 8 + 0.9, 0.08, cz0 - cz1, 2, 0.3), mat(0xe9ecf3, { roughness: 0.9 }));
    cp.position.set(0, 0, (cz0 + cz1) / 2); cp.receiveShadow = true; scene.add(cp);
    const band = (pointFn, total, w, y, color, closed) => {
      const N = 240, pos = [], idx = [];
      for (let i = 0; i <= N; i++) { const p = pointFn(total * i / N); const nx = -p.hz, nz = p.hx; pos.push(p.x + nx * w / 2, y, p.z + nz * w / 2, p.x - nx * w / 2, y, p.z - nz * w / 2); if (i < N) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.95, side: THREE.DoubleSide })); m.receiveShadow = true; scene.add(m);
    };
    const curb = (pointFn, from, to, off) => {
      const pts = []; const n = 120; for (let i = 0; i <= n; i++) { const p = pointFn(from + (to - from) * i / n); pts.push(new THREE.Vector3(p.x - p.hz * off, 0.1, p.z + p.hx * off)); }
      const t = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n * 2, 0.065, 8, false), M.curb); t.castShadow = true; scene.add(t);
    };
    const lp = u => { const p = loopPoint(u); return { x: p.x, z: p.z, hx: p.tx, hz: p.tz }; };
    const LW = LOOP.lanes * LOOP.laneW + 0.25;
    band(lp, LOOP.P, LW, 0.05, 0xc5cad8);
    // 外側の縁石：ゲート（下中央）と合流点は開ける
    const gap = 0.55, gU = LOOP.gateU, eL = LOOP.entryL, eR = LOOP.entryR;
    curb(lp, eL + gap, eR - gap, -LW / 2); curb(lp, eR + gap, gU - gap, -LW / 2); curb(lp, gU + gap, LOOP.P + eL - gap, -LW / 2);
    curb(lp, 0, LOOP.P, LW / 2);
    // 中島（芝生と木）
    const isl = new THREE.Mesh(new THREE.CapsuleGeometry(LOOP.r - LW / 2 - 0.05, LOOP.hx * 2, 8, 24), mat(0x9fd68a, { roughness: 1 }));
    isl.rotation.z = Math.PI / 2; isl.scale.set(0.08, 1, 1); isl.position.set(LOOP.cx, 0.06, LOOP.cz); isl.receiveShadow = true; scene.add(isl);
    tree(LOOP.cx - 0.8, LOOP.cz, 0.75); tree(LOOP.cx + 0.8, LOOP.cz, 0.75); tree(LOOP.cx, LOOP.cz - 0.1, 0.6);
    // ゲートの看板
    const gp = loopPoint(gU);
    const gs = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex('のりば', '#ff7eb6', '#fff', 192, 72, 38), depthTest: false })); gs.scale.set(1.2, 0.45, 1); gs.position.set(gp.x, 0.9, gp.z + 0.55); gs.renderOrder = 9; scene.add(gs);
    // 待機列（左右）
    for (const sd of ['L', 'R']) { const fp = s => feedPath(sd, s); const W2 = FEED_LANES * FEED_W + 0.25; band(fp, FEEDS[sd].L, W2, 0.05, 0xc5cad8); curb(fp, 0.25, FEEDS[sd].L, W2 / 2); curb(fp, 0.25, FEEDS[sd].L, -W2 / 2); }
    this.feedLabel = {};
    for (const sd of ['L', 'R']) { const end = FEEDS[sd].pl[3]; const sp = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false })); sp.scale.set(0.9, 0.45, 1); sp.position.set(end[0], 0.9, end[1] + 0.4); sp.renderOrder = 9; scene.add(sp); this.feedLabel[sd] = { sp, key: '' }; }
    // 乗客（インスタンス描画）
    const n = FEED_VISIBLE * 2 + LOOP.N * LOOP.lanes + 8;
    this.crowd = {
      col: new THREE.InstancedMesh(this.PG.col, mat(0xffffff), n),
      dark: new THREE.InstancedMesh(this.PG.dark, mat(0xffffff), n),
      neu: new THREE.InstancedMesh(this.PG.neu, M.neu, n),
      out: new THREE.InstancedMesh(this.PG.out, M.out, n), n,
    };
    for (const k of ['col', 'dark', 'neu', 'out']) { this.crowd[k].castShadow = k === 'col'; this.crowd[k].instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(this.crowd[k]); }
    this.crowd.col.setColorAt(0, new THREE.Color(1, 1, 1)); this.crowd.dark.setColorAt(0, new THREE.Color(1, 1, 1));
  }

  // ---------- カメラ ----------
  fit() {
    const w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    const pitch = 56 * Math.PI / 180, dir = new THREE.Vector3(0, Math.sin(pitch), Math.cos(pitch));
    const pts = [];
    for (const x of [-PLAZA.hx - 0.7, PLAZA.hx + 0.7]) for (const z of [RING.bottom + 0.55, FEED_TOP - 0.25 - 0.45]) for (const y of [0, 0.6]) pts.push(new THREE.Vector3(x, y, z));
    const target = new THREE.Vector3(0, 0, -3); let d = 40;
    for (let it = 0; it < 80; it++) {
      camera.position.copy(target).addScaledVector(dir, d); camera.lookAt(target); camera.updateMatrixWorld();
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (const p of pts) { const v = p.clone().project(camera); x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); }
      d *= Math.pow(Math.max((x1 - x0) / 1.96, (y1 - y0) / 1.96), 0.6);
      target.z -= ((y0 + y1) / 2) * d * 0.12;
    }
    camera.position.copy(target).addScaledVector(dir, d); camera.lookAt(target);
  }

  // ---------- ステージ ----------
  load(game) {
    for (const v of this.vehicles.values()) scene.remove(v.obj);
    this.vehicles.clear();
    for (const f of this.flying) { f.obj.visible = false; this.walkPool.push(f.obj); } this.flying = [];
    this.game = game;
    this.feedDisp = game.feed;
    game.vehicles.forEach((v, i) => {
      const g = this.GEO[v.size], obj = new THREE.Group(), inner = new THREE.Group(); obj.add(inner);
      const add = (geo, m, cast = true) => { const me = new THREE.Mesh(geo, m); me.castShadow = cast; me.receiveShadow = true; inner.add(me); return me; };
      const parts = { body: add(g.body, this.CM[v.color].body), dark: add(g.dark, this.CM[v.color].dark) };
      add(g.neu, M.neu); add(g.out, M.out, false); parts.arrow = add(g.arrow, M.arrow, false);
      if (v.special) { const cr = new THREE.Group(); const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.19, 0.1, 16, 1, true), M.gold); cr.add(ring); for (let k = 0; k < 5; k++) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.13, 8), M.gold); const a = k / 5 * Math.PI * 2; c.position.set(Math.cos(a) * 0.17, 0.1, Math.sin(a) * 0.17); cr.add(c); } cr.position.set(g.len / 2 - 0.36, 1.42, 0); cr.traverse(m => m.castShadow = true); inner.add(cr); }
      scene.add(obj);
      this.vehicles.set(v.id, { obj, inner, parts, anim: null, drop: 0.25 + hash(i) * 0.5, wig: 0, hop: 0, phase: hash(i + 9) * 6, path: null });
    });
    this.syncAll();
  }
  setColor(id) { const r = this.vehicles.get(id), v = this.game.vehicles[id]; r.parts.body.material = this.CM[v.color].body; r.parts.dark.material = this.CM[v.color].dark; r.wig = 0.4; }
  isAnimating(id) { const r = this.vehicles.get(id); return !r || !!r.anim || r.drop > 0; }
  introDone() { for (const r of this.vehicles.values()) if (r.drop > 0) return false; return true; }

  // タップ位置 → 盤面座標
  pick(clientX, clientY) {
    const r = cv.getBoundingClientRect();
    const ndc = new THREE.Vector2((clientX - r.left) / r.width * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(ndc, camera);
    const out = [];
    for (const y of [0.85, 0.5]) { const p = new THREE.Vector3(); if (this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), p)) out.push({ x: p.x, z: p.z }); }
    return out;
  }

  // ---------- 演出の開始 ----------
  bump(id, dist, blockerId) {
    const r = this.vehicles.get(id);
    r.anim = { type: 'bump', t: 0, dur: 0.22 + dist * 0.05, dist: Math.max(0.08, dist) };
    if (blockerId != null) { const b = this.vehicles.get(blockerId); if (b) b.wig = 0.45; }
    this.fxPop(this.game.vehicles[id], '!');
  }
  driveOut(id, slot, cb) {
    const v = this.game.vehicles[id], r = this.vehicles.get(id);
    const hx = Math.cos(v.ang), hz = Math.sin(v.ang);
    // 周回道路にぶつかる点
    let t = 1e9;
    if (hx > 1e-6) t = Math.min(t, (RING.hx - v.x) / hx); if (hx < -1e-6) t = Math.min(t, (-RING.hx - v.x) / hx);
    if (hz > 1e-6) t = Math.min(t, (RING.bottom - v.z) / hz); if (hz < -1e-6) t = Math.min(t, (RING.top - v.z) / hz);
    const P1 = [v.x + hx * t, v.z + hz * t];
    const pts = [[v.x, v.z], [v.x + hx * (t - 0.6), v.z + hz * (t - 0.6)], P1];
    // 道路を回って駐車場前へ（近いほうの回り）
    const sx = slotX(slot), entry = [sx, RING.top];
    const HX = RING.hx, H = RING.bottom - RING.top, per = 4 * HX + 2 * H;
    const param = ([x, z]) => {
      if (Math.abs(z - RING.top) < 0.05) return x + HX;
      if (Math.abs(x - HX) < 0.05) return 2 * HX + (z - RING.top);
      if (Math.abs(z - RING.bottom) < 0.05) return 2 * HX + H + (HX - x);
      return 4 * HX + H + (RING.bottom - z);
    };
    const corners = [[0, [-HX, RING.top]], [2 * HX, [HX, RING.top]], [2 * HX + H, [HX, RING.bottom]], [4 * HX + H, [-HX, RING.bottom]]];
    const ua = param(P1), ub = param(entry);
    const cw = ((ub - ua) % per + per) % per, ccw = per - cw;
    const cand = [];
    for (const [u, c] of corners) for (const k of [-1, 0, 1]) cand.push([u + k * per, c]);
    if (cw <= ccw) cand.filter(([u]) => u > ua + 0.05 && u < ua + cw - 0.05).sort((p, q) => p[0] - q[0]).forEach(([, c]) => pts.push(c));
    else cand.filter(([u]) => u < ua - 0.05 && u > ua - ccw + 0.05).sort((p, q) => q[0] - p[0]).forEach(([, c]) => pts.push(c));
    pts.push(entry, [sx, RING.top - 0.7], [sx, SLOT_Z]);
    const v3 = []; for (let i = 0; i < pts.length; i++) { const p = pts[i]; if (i > 0 && Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) < 0.05) continue; v3.push(new THREE.Vector3(p[0], 0, p[1])); }
    const smooth = new THREE.CatmullRomCurve3(this.roundCorners(v3), false, 'centripetal', 0.2);
    const L = smooth.getLength();
    const leftAt = (Math.hypot(P1[0] - v.x, P1[1] - v.z) - 0.3) / L;
    r.anim = { type: 'drive', curve: smooth, L, s: 0, speed: 0, leftAt, leftDone: false, cb, t0: this.time + id * 1e-6 };
    r.wig = 0;
  }
  roundCorners(v3) { // 曲がり角の前後に点を足してなめらかに
    const out = [v3[0]];
    for (let i = 1; i < v3.length - 1; i++) {
      const A = v3[i - 1], B = v3[i], C = v3[i + 1];
      const r1 = Math.min(0.7, A.distanceTo(B) / 2), r2 = Math.min(0.7, B.distanceTo(C) / 2);
      out.push(B.clone().lerp(A, r1 / A.distanceTo(B)), B.clone().lerp(C, r2 / B.distanceTo(C)));
    }
    out.push(v3[v3.length - 1]);
    return out;
  }
  liftOut(id, slot, cb) { // VIPクレーン
    const v = this.game.vehicles[id], r = this.vehicles.get(id);
    r.anim = { type: 'lift', t: 0, dur: 1.0, x0: v.x, z0: v.z, a0: headingRot(v.ang), x1: slotX(slot), z1: SLOT_Z, cb };
  }
  boardPassenger(e, cb) { // ゲート正面で降りて、一列になって車まで歩く
    const id = e.id, lp = loopPoint(e.u), off = (e.lane - (LOOP.lanes - 1) / 2) * LOOP.laneW;
    const p = { x: lp.x - lp.tz * off, z: lp.z + lp.tx * off };
    const v = this.game.vehicles[id];
    let obj = this.walkPool.pop();
    if (!obj) { obj = new THREE.Group(); const mb = new THREE.Mesh(this.PG.col, this.CM[0].body), md = new THREE.Mesh(this.PG.dark, this.CM[0].dark); mb.castShadow = true; obj.add(mb, md, new THREE.Mesh(this.PG.neu, M.neu), new THREE.Mesh(this.PG.out, M.out)); obj.userData.mb = mb; obj.userData.md = md; scene.add(obj); }
    obj.userData.mb.material = this.CM[v.color].body; obj.userData.md.material = this.CM[v.color].dark; obj.visible = true;
    const sx = slotX(v.slot), door = SLOT_Z - SLOT_LEN / 2 + 0.15;
    const pts = [[p.x, p.z], [p.x, LOOP.cz + LOOP.r + 0.45], [sx, SLOT_Z - SLOT_LEN / 2 - 0.35], [sx, door]];
    let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    this.flying.push({ obj, t: 0, dur: Math.max(0.25, L / 7.5), pts, L, id, cb });
  }
  depart(id, cb) { const r = this.vehicles.get(id); r.anim = { type: 'depart', t: 0, dur: 0.75, cb }; this.fxPop(this.game.vehicles[id], '♪'); }
  fxPop(v, ch) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex(ch, null, ch === '!' ? '#ff4d4f' : '#ff7eb6', 128, 128, 100), depthTest: false }));
    sp.renderOrder = 20; sp.scale.set(0.8, 0.8, 1);
    const r = this.vehicles.get(v.id); const o = r ? r.obj.position : { x: v.x, z: v.z };
    sp.position.set(o.x, 1.6, o.z); scene.add(sp);
    this.fx.push({ sp, t: 0, dur: 0.6 });
  }
  // ---------- 毎フレーム ----------
  update(dt, ev) {
    this.time += dt;
    const G = this.game; if (!G) return;
    this.feedDisp += (G.feed - this.feedDisp) * Math.min(1, dt * 8);
    for (const [id, r] of this.vehicles) {
      const v = G.vehicles[id];
      if (r.drop > 0) r.drop = Math.max(0, r.drop - dt);
      if (r.wig > 0) r.wig = Math.max(0, r.wig - dt);
      if (r.hop > 0) r.hop = Math.max(0, r.hop - dt);
      const a = r.anim;
      if (!a) continue;
      if (a.type === 'bump') { a.t += dt; if (a.t >= a.dur) r.anim = null; }
      else if (a.type === 'drive') {
        // 前を走る車に近づきすぎたら待つ（先に出た車が優先。重なり防止）
        const me = a.curve.getPointAt(Math.min(a.s, 0.9999)), hd = a.curve.getTangentAt(Math.min(a.s, 0.995));
        let hold = false;
        for (const [oid, o] of this.vehicles) { const b = o.anim; if (oid === id || !b || b.type !== 'drive' || b.t0 > a.t0) continue; const op = b.curve.getPointAt(Math.min(b.s, 0.9999)); const dx = op.x - me.x, dz = op.z - me.z, d = Math.hypot(dx, dz); if (d < 1.55 && (dx * hd.x + dz * hd.z) / (d || 1) > 0.2) { hold = true; break; } }
        a.speed = hold ? 0 : Math.min(11, a.speed + dt * 40);
        const remain = (1 - a.s) * a.L; const sp = remain < 1.2 ? Math.max(2.5, a.speed * remain / 1.2) : a.speed;
        a.s = Math.min(1, a.s + sp * dt / a.L);
        if (!a.leftDone && a.s >= a.leftAt) { a.leftDone = true; ev.left(id); }
        if (a.s >= 1) { r.anim = null; r.hop = 0.2; if (!a.leftDone) ev.left(id); a.cb && a.cb(); }
      } else if (a.type === 'lift') { a.t += dt; if (a.t >= a.dur) { r.anim = null; r.hop = 0.2; a.cb && a.cb(); } }
      else if (a.type === 'depart') { a.t += dt; if (a.t >= a.dur) { r.anim = null; r.obj.visible = false; a.cb && a.cb(); } }
    }
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const f = this.flying[i]; f.t += dt;
      if (f.t >= f.dur) { f.obj.visible = false; this.walkPool.push(f.obj); this.flying.splice(i, 1); const r = this.vehicles.get(f.id); if (r) r.hop = 0.16; f.cb && f.cb(); }
    }
    for (let i = this.fx.length - 1; i >= 0; i--) { const f = this.fx[i]; f.t += dt; const u = f.t / f.dur; f.sp.position.y += dt * 1.5; f.sp.material.opacity = 1 - u; if (u >= 1) { scene.remove(f.sp); this.fx.splice(i, 1); } }
  }
  syncAll() { this.render(true); }
  render(noDraw) {
    const G = this.game; if (!G) return;
    const T = this.time;
    const ease = t => t < 0 ? 0 : t > 1 ? 1 : 1 - Math.pow(1 - t, 3), eio = t => t < 0 ? 0 : t > 1 ? 1 : t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    // 車
    for (const [id, r] of this.vehicles) {
      const v = G.vehicles[id], o = r.obj, a = r.anim;
      let x = v.x, z = v.z, y = 0, ry = headingRot(v.ang), sc = 1, sy = 1, rz = 0;
      if (v.state === 'gone') { o.visible = false; continue; }
      o.visible = true;
      if (a && a.type === 'drive') {
        const s = Math.min(a.s, 0.9999), p = a.curve.getPointAt(s), tg = a.curve.getTangentAt(Math.min(s, 0.995));
        x = p.x; z = p.z; ry = Math.atan2(-tg.z, tg.x); y = Math.abs(Math.sin(T * 30)) * 0.03;
        rz = -Math.min(0.08, a.speed * 0.01) * (a.s < 0.05 ? 1 : 0.3);
      } else if (a && a.type === 'lift') {
        const u = eio(a.t / a.dur); x = a.x0 + (a.x1 - a.x0) * u; z = a.z0 + (a.z1 - a.z0) * u; y = Math.sin(u * Math.PI) * 3.2; ry = a.a0 + (Math.PI / 2 - a.a0) * u;
      } else if (v.state === 'parked' || (v.state === 'departing' && (!a || a.type !== 'depart'))) {
        x = slotX(v.slot); z = SLOT_Z; ry = Math.PI / 2;
        if (v.count >= v.cap) y = Math.abs(Math.sin(T * 16)) * 0.12;
      } else if (a && a.type === 'depart') {
        const u = a.t / a.dur; x = slotX(v.slot); z = SLOT_Z - eio(u) * 1.6; ry = Math.PI / 2 + eio(u) * Math.PI * 2; y = Math.sin(Math.min(1, u) * Math.PI * 0.8) * 2.2; sc = 1 - eio(u);
      } else if (v.state === 'board' || v.state === 'exiting') {
        sy = 1 + Math.sin(T * 2.4 + r.phase) * 0.012;
        if (r.drop > 0) y = r.drop * r.drop * 26;
        if (a && a.type === 'bump') {
          const u = a.t / a.dur, off = (u < 0.45 ? eio(u / 0.45) : eio((1 - u) / 0.55)) * a.dist;
          x += Math.cos(v.ang) * off; z += Math.sin(v.ang) * off;
          if (u > 0.4 && u < 0.6) rz = 0.12;
        }
      }
      if (r.wig > 0) ry += Math.sin(r.wig * 50) * 0.1 * Math.min(1, r.wig * 4);
      if (r.hop > 0) { const u = r.hop / 0.2; y += Math.sin(u * Math.PI) * 0.15; sy *= 1 - Math.sin(u * Math.PI) * 0.05; }
      o.position.set(x, y, z); o.rotation.set(0, ry, 0); o.scale.setScalar(Math.max(0.001, sc));
      r.inner.rotation.z = rz; r.inner.scale.set(1, sy, 1);
      r.parts.arrow.visible = v.state === 'board';
      if (v.state === 'board') { const ok = this.exitable ? this.exitable.has(id) : true; r.parts.arrow.material = ok ? M.arrow : M.arrowOff; r.parts.arrow.position.y = ok ? 0.03 + Math.abs(Math.sin(T * 5 + r.phase)) * 0.06 : 0; }
    }
    // 乗客の群衆
    const C = this.crowd, m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s3 = new THREE.Vector3(1.15, 1.15, 1.15), col = new THREE.Color();
    let n = 0;
    const put = (x, z, fx, fz, color, j) => {
      if (n >= C.n) return;
      const bob = Math.abs(Math.sin(T * 7 + j * 0.9)) * 0.03;
      m4.compose(new THREE.Vector3(x + (hash(j) - 0.5) * 0.05, 0.07 + bob, z + (hash(j + 3) - 0.5) * 0.05), q.setFromEuler(e.set(0, Math.atan2(-fz, fx) + (hash(j + 7) - 0.5) * 0.4, 0)), s3);
      C.col.setMatrixAt(n, m4); C.dark.setMatrixAt(n, m4); C.neu.setMatrixAt(n, m4); C.out.setMatrixAt(n, m4); C.col.setColorAt(n, col.set(COLORS[color].body)); C.dark.setColorAt(n, col.set(COLORS[color].dark)); n++;
    };
    // ループ内（回転しながら歩く）
    const NL = LOOP.N;
    for (let lane = 0; lane < LOOP.lanes; lane++) for (let k = 0; k < NL; k++) {
      const c = G.ring[lane * NL + k]; if (c < 0) continue;
      const u = ((k + G.offset) % NL) * LOOP.sp, lp = loopPoint(u), o = (lane - (LOOP.lanes - 1) / 2) * LOOP.laneW;
      put(lp.x - lp.tz * o, lp.z + lp.tx * o, lp.tx, lp.tz, c, lane * 997 + k);
    }
    // 待機列（左→右の順に合流）
    const fd = this.feedDisp;
    for (const sd of ['L', 'R']) {
      const i0 = sd === 'L' ? G.feed : Math.max(G.split, G.feed), i1 = sd === 'L' ? G.split : G.queue.length;
      const base = sd === 'L' ? fd : Math.max(G.split, fd);
      for (let i = i0; i < i1; i++) {
        const kk = i - base, rank = Math.floor(kk / FEED_LANES), lane = ((i % FEED_LANES) + FEED_LANES) % FEED_LANES;
        const sAlong = Math.max(0, kk / FEED_LANES) * FEED_SP + 0.2; if (sAlong > FEEDS[sd].L - 0.1) break;
        const p = feedPath(sd, sAlong), o = (lane - 1) * FEED_W;
        put(p.x - p.hz * o, p.z + p.hx * o, -p.hx, -p.hz, G.queue[i], i);
      }
      const rest = i1 - i0, L = this.feedLabel[sd], key = String(rest);
      if (L.key !== key) { L.key = key; if (L.sp.material.map) L.sp.material.map.dispose(); L.sp.material.map = labelTex(rest + '匹', '#6b7280', '#fff'); L.sp.material.needsUpdate = true; }
      L.sp.visible = rest > 0;
    }
    for (const k of ['col', 'dark', 'neu', 'out']) { C[k].count = n; C[k].instanceMatrix.needsUpdate = true; }
    for (const k of ['col', 'dark']) if (C[k].instanceColor) C[k].instanceColor.needsUpdate = true;
    // 飛び乗り中の乗客
    for (const f of this.flying) {
      let d = (f.t / f.dur) * f.L, i = 1, x = f.pts[0][0], z = f.pts[0][1], dx = 1, dz = 0;
      for (; i < f.pts.length; i++) { const A = f.pts[i - 1], B = f.pts[i], l = Math.hypot(B[0] - A[0], B[1] - A[1]); dx = B[0] - A[0]; dz = B[1] - A[1]; if (d <= l || i === f.pts.length - 1) { const u = l ? Math.min(1, d / l) : 1; x = A[0] + dx * u; z = A[1] + dz * u; break; } d -= l; }
      const end = f.t / f.dur > 0.85 ? (1 - (f.t / f.dur - 0.85) / 0.15) : 1;
      f.obj.position.set(x, 0.08 + Math.abs(Math.sin(f.t * 22)) * 0.07, z); f.obj.rotation.y = Math.atan2(-dz, dx); f.obj.scale.setScalar(1.15 * Math.max(0.05, end));
    }
    // 駐車場
    for (let i = 0; i < 8; i++) {
      const S = this.slots[i], locked = i !== VIP && i >= G.open, id = G.slots[i];
      S.m.material = i === VIP ? M.vip : locked ? M.slotLock : M.slot;
      S.m.position.y = 0.075 + (i === VIP && this.vipMode ? Math.abs(Math.sin(T * 6)) * 0.08 : 0);
      S.sign.visible = (locked || i === VIP) && id < 0;
      const v = id >= 0 ? G.vehicles[id] : null, show = v && (v.state === 'parked' || v.state === 'departing') && !(this.vehicles.get(id).anim && this.vehicles.get(id).anim.type === 'depart');
      S.badge.visible = !!show;
      if (show) { const key = v.count + '/' + v.cap + ':' + v.color; if (S.key !== key) { S.key = key; if (S.badge.material.map) S.badge.material.map.dispose(); S.badge.material.map = labelTex(v.count + '/' + v.cap, COLORS[v.color].dark, '#fff'); S.badge.material.needsUpdate = true; } }
      if (this.slotShake > 0) S.m.position.x = slotX(i) + Math.sin(this.slotShake * 60) * 0.06 * this.slotShake; else S.m.position.x = slotX(i);
    }
    if (this.slotShake > 0) this.slotShake = Math.max(0, this.slotShake - 0.03);
    if (!noDraw) renderer.render(scene, camera);
  }
  slotPick(x, z) { if (Math.abs(z - SLOT_Z) > SLOT_LEN / 2 + 0.1) return -1; for (let i = 0; i < 8; i++) if (Math.abs(x - slotX(i)) < SLOT_DX / 2) return i; return -1; }
}
