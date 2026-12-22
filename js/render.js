// =========================================================
//  3D描画・演出（Three.js）  ゲームルールは logic.js 側
// =========================================================
import * as THREE from '../lib/three.bundle.js';
import { LOT as PLAZA, RING, VIP, SIZES, LOOP, loopPoint, GRID, footprint } from './logic.js';
import { catCanvas } from './art.js';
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
const FEED_LANES = 4, FEED_W = 0.34, FEED_SP = 0.38, FEED_X = 3.7, VIEW_TOP = -15.3, KIT = 1.45;
const headingRot = ang => -ang;
function lerpYaw(a, b, t) { const d = ((b - a) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI; return a + d * t; } // (cos,sin)=(x,z) 方向 → three の rotation.y

// ---------- 基本 ----------
let renderer, scene, camera, cv;
const M = {};
// アニメ調（トゥーン陰影＋輪郭線）
const GRAD = (() => { const d = new Uint8Array([168, 168, 168, 255, 214, 214, 214, 255, 255, 255, 255, 255]); const t = new THREE.DataTexture(d, 3, 1); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();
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
// ---------- イラスト（ステッカー）表示 ----------
// 猫は3Dモデルをやめ、art.js で手描き風に描いた絵をカメラに向けた板に貼って表示する
const PITCH = 50 * Math.PI / 180;
const TEX = new Map();
function tex(c) { let t = TEX.get(c); if (!t) { t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; TEX.set(c, t); } return t; }
const PLANE = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);   // 下端が原点
const stickerMat = () => new THREE.MeshBasicMaterial({ transparent: true, alphaTest: 0.35, side: THREE.DoubleSide });
const SHADOW = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); const g = x.createRadialGradient(32, 32, 4, 32, 32, 32); g.addColorStop(0, 'rgba(60,40,30,.35)'); g.addColorStop(1, 'rgba(60,40,30,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); return new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }); })();
const SHADOW_GEO = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
function badgeTex(on) { // 進む向きの矢印バッジ（出られる＝白く光る／塞がれている＝灰色）
  const c = document.createElement('canvas'); c.width = c.height = 96; const x = c.getContext('2d');
  x.fillStyle = on ? '#ffffff' : '#c9cbd3'; x.strokeStyle = '#5b3f31'; x.lineWidth = 6; x.beginPath(); x.arc(48, 48, 40, 0, 7); x.fill(); x.stroke();
  x.fillStyle = on ? '#ff7a9c' : '#8b8f9c'; x.beginPath(); x.moveTo(48, 18); x.lineTo(74, 48); x.lineTo(58, 48); x.lineTo(58, 76); x.lineTo(38, 76); x.lineTo(38, 48); x.lineTo(22, 48); x.closePath(); x.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const BADGE_ON = badgeTex(true), BADGE_OFF = badgeTex(false);
const KS = 0.52;  // 子猫の大きさ
// ---------- 乗客の列のコース ----------
// 待機列（左上・右上）のコース：先頭はループへの合流点
function feedPoly(side) {
  const sg = side === 'L' ? -1 : 1, ex = sg * (side === 'L' ? -LOOP.entryL + LOOP.hx : LOOP.entryR - LOOP.hx);
  const top = LOOP.cz - LOOP.r;
  return [[ex, top - LOOP.lanes * LOOP.laneW / 2 - 0.1], [ex, top - 1.2], [sg * FEED_X, top - 2.3], [sg * FEED_X, -60]]; // 奥は画面の外へ続く
}
const FEEDS = {};
for (const sd of ['L', 'R']) { const pl = feedPoly(sd); let L = 0; const seg = []; for (let i = 1; i < pl.length; i++) { const l = Math.hypot(pl[i][0] - pl[i - 1][0], pl[i][1] - pl[i - 1][1]); seg.push(l); L += l; } FEEDS[sd] = { pl, seg, L }; }
function feedPath(side, s) {
  const F = FEEDS[side]; s = Math.max(0, Math.min(F.L, s));
  for (let i = 0; i < F.seg.length; i++) { const A = F.pl[i], B = F.pl[i + 1], l = F.seg[i]; if (s <= l || i === F.seg.length - 1) { const u = Math.min(1, s / l); return { x: A[0] + (B[0] - A[0]) * u, z: A[1] + (B[1] - A[1]) * u, hx: (B[0] - A[0]) / l, hz: (B[1] - A[1]) / l }; } s -= l; }
}
const FEED_VISIBLE = 150; // 画面に入る手前の分だけ描く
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
    this.kitTex = COLORS.map(c => [0, 1].map(f => tex(catCanvas('kittenStep', c.body, c.dark, 'awake', f, 128))));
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
    const cz0 = SLOT_Z - SLOT_LEN / 2 - 0.4, cz1 = -62;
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
    // 乗客の子猫（色×歩きコマごとにまとめて描く）
    const n = FEED_VISIBLE * 2 + LOOP.N * LOOP.lanes + 8;
    this.crowd = this.kitTex.map(fr => fr.map(t => { const m = new THREE.InstancedMesh(PLANE, Object.assign(stickerMat(), { map: t }), n); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; scene.add(m); return m; }));
    this.crowdN = n;
  }

  // ---------- カメラ ----------
  fit() {
    const w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    const pitch = PITCH, dir = new THREE.Vector3(0, Math.sin(pitch), Math.cos(pitch));
    const pts = [];
    for (const x of [-PLAZA.hx - 0.15, PLAZA.hx + 0.15]) for (const z of [RING.bottom + 0.55, VIEW_TOP]) for (const y of [0, 0.6]) pts.push(new THREE.Vector3(x, y, z));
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
      const obj = new THREE.Group();
      const spr = new THREE.Mesh(PLANE, stickerMat()); spr.rotation.x = -PITCH; spr.userData.id = v.id; obj.add(spr);
      const sh = new THREE.Mesh(SHADOW_GEO, SHADOW); sh.position.y = 0.03; obj.add(sh);
      const badge = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42), new THREE.MeshBasicMaterial({ map: BADGE_ON, transparent: true, alphaTest: 0.3 })); obj.add(badge);
      const riders = [0, 1, 2, 3].map(() => { const m = new THREE.Mesh(PLANE, stickerMat()); m.rotation.x = -PITCH; m.visible = false; obj.add(m); return m; });
      let crown = null;
      if (v.special) { crown = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex('👑', null, '#ffc632', 128, 128, 80), depthTest: false })); crown.scale.set(0.5, 0.5, 1); crown.renderOrder = 8; obj.add(crown); }
      scene.add(obj);
      const f = footprint(v);
      this.vehicles.set(v.id, { obj, spr, sh, badge, riders, crown, fw: f.w * GRID.cell, fh: f.h * GRID.cell, anim: null, drop: 0.25 + hash(i) * 0.5, wig: 0, hop: 0, phase: hash(i + 9) * 6, yaw: headingRot(v.ang), key: '' });
    });
    this.syncAll();
  }
  setColor(id) { const r = this.vehicles.get(id); r.key = ''; r.wig = 0.4; }
  // タップした位置の猫（絵に当たった一番手前の猫）
  pickVehicle(clientX, clientY) {
    const rc = cv.getBoundingClientRect(); const ndc = new THREE.Vector2((clientX - rc.left) / rc.width * 2 - 1, -((clientY - rc.top) / rc.height) * 2 + 1);
    this.ray.setFromCamera(ndc, camera);
    const list = []; for (const [id, r] of this.vehicles) if (this.game.vehicles[id].state === 'board') list.push(r.spr);
    const hit = this.ray.intersectObjects(list, false)[0];
    return hit ? hit.object.userData.id : null;
  }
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
    if (!obj) { obj = new THREE.Mesh(PLANE, stickerMat()); obj.rotation.x = -PITCH; scene.add(obj); }
    obj.userData.color = v.color; obj.visible = true;
    const sx = slotX(v.slot), door = SLOT_Z - 0.2;
    const pts = [[p.x, p.z], [p.x, LOOP.cz + LOOP.r + 0.45], [sx, SLOT_Z - SLOT_LEN / 2 - 0.35], [sx, door]];
    let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    this.flying.push({ obj, t: 0, dur: Math.max(0.25, L / 7.5), pts, L, id, cb });
  }
  depart(id, cb) { // 満員：くるっと向きを変えて道路へダッシュで去る
    const r = this.vehicles.get(id), v = this.game.vehicles[id], sx = slotX(v.slot), side = sx <= 0 ? -1 : 1;
    const pts = [new THREE.Vector3(sx, 0, SLOT_Z), new THREE.Vector3(sx, 0, SLOT_Z + 1.2), new THREE.Vector3(sx + side * 0.6, 0, RING.top), new THREE.Vector3(side * (RING.hx + 0.2), 0, RING.top + 0.2), new THREE.Vector3(side * 9, 0, RING.top + 0.4)];
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.3);
    r.anim = { type: 'drive', depart: true, curve, L: curve.getLength(), s: 0, speed: 0, leftAt: 2, leftDone: true, cb, t0: this.time + id * 1e-6 };
    this.fxPop(v, '♪');
  }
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
        a.speed = hold ? 0 : Math.min(a.depart ? 9 : 11, a.speed + dt * 40);
        { const tg = a.curve.getTangentAt(Math.min(a.s, 0.995)); r.yaw = lerpYaw(r.yaw, Math.atan2(-tg.z, tg.x), Math.min(1, dt * 14)); }
        const remain = (1 - a.s) * a.L; const sp = remain < 1.2 ? Math.max(2.5, a.speed * remain / 1.2) : a.speed;
        a.s = Math.min(1, a.s + sp * dt / a.L);
        if (!a.leftDone && a.s >= a.leftAt) { a.leftDone = true; ev.left(id); }
        if (a.s >= 1) { r.anim = null; if (a.depart) r.obj.visible = false; else r.hop = 0.2; if (!a.leftDone) ev.left(id); a.cb && a.cb(); }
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
    // 猫（ステッカー）
    const setSpr = (r, kind, c, mood, frame, w, h, flip) => {
      const key = kind + c + mood + frame;
      if (r.key !== key) { r.key = key; r.spr.material.map = tex(catCanvas(kind, COLORS[c].body, COLORS[c].dark, mood, frame)); r.spr.material.needsUpdate = true; }
      r.spr.scale.set(flip ? -w : w, h, 1);
    };
    for (const [id, r] of this.vehicles) {
      const v = G.vehicles[id], o = r.obj, a = r.anim;
      if (v.state === 'gone' || (a && a.type === 'drive' && a.depart && a.s >= 1)) { o.visible = false; continue; }
      o.visible = true;
      let x = v.x, z = v.z, y = 0, sc = 1, sq = 0, tilt = 0;
      const sideW = Math.max(r.fw, r.fh) * 1.22, frontW = Math.min(r.fw, r.fh) * 1.38;
      const fr4 = Math.floor(T * 12 + r.phase * 3) % 4;
      let kind, mood = 'awake', frame = 0, w, h, flip = false, onBoard = v.state === 'board';
      if (a && a.type === 'drive') {
        const s = Math.min(a.s, 0.9999), p = a.curve.getPointAt(s), tg = a.curve.getTangentAt(Math.min(s, 0.995));
        x = p.x; z = p.z; frame = fr4;
        if (Math.abs(tg.x) >= Math.abs(tg.z)) { kind = 'run'; flip = tg.x < 0; w = sideW; h = w / 1.4; }
        else { kind = tg.z < 0 ? 'backRun' : 'frontRun'; w = frontW; h = w; }
        y = Math.abs(Math.sin(T * 24 + r.phase)) * 0.06;
        const k = a.depart ? 1 : Math.min(1, Math.max(0, (a.s - 0.82) / 0.18));
        sc = 1 + (Math.min(1, (SLOT_DX - 0.15) / w) - 1) * k;
      } else if (a && a.type === 'lift') {
        const u = eio(a.t / a.dur); x = a.x0 + (a.x1 - a.x0) * u; z = a.z0 + (a.z1 - a.z0) * u; y = Math.sin(u * Math.PI) * 3.2;
        kind = 'front'; mood = 'happy'; w = frontW; h = w; sc = 1 + (Math.min(1, (SLOT_DX - 0.15) / w) - 1) * u; tilt = Math.sin(T * 10) * 0.15;
      } else if (v.state === 'parked' || v.state === 'departing') {
        x = slotX(v.slot); z = SLOT_Z + 0.5; kind = 'back'; w = frontW; h = w; sc = Math.min(1, (SLOT_DX - 0.15) / w);
        frame = v.count >= v.cap ? fr4 : (Math.floor(T * 2 + r.phase) % 4 === 0 ? 1 : 0);
        if (v.count >= v.cap) y = Math.abs(Math.sin(T * 16)) * 0.12;
      } else {
        const ok = this.exitable ? this.exitable.has(id) : true;
        mood = ok ? 'awake' : 'sleepy';
        if (v.dir % 2 === 0) { kind = 'side'; flip = v.dir === 2; w = sideW; h = w / 1.4; }
        else { kind = v.dir === 1 ? 'front' : 'back'; w = frontW; h = w; if (kind === 'back') frame = Math.floor(T * 1.5 + r.phase) % 4; }
        z += r.fh * 0.28;
        sq = Math.sin(T * 2.4 + r.phase) * 0.02;                                  // ゆっくり呼吸
        if (r.drop > 0) y = r.drop * r.drop * 26;
        if (a && a.type === 'bump') {
          const u = a.t / a.dur, off = (u < 0.45 ? eio(u / 0.45) : eio((1 - u) / 0.55)) * a.dist;
          x += Math.cos(v.ang) * off; z += Math.sin(v.ang) * off; if (u > 0.4 && u < 0.6) sq = -0.1;
        }
      }
      setSpr(r, kind, v.color, mood, frame, w, h, flip);
      if (r.wig > 0) tilt += Math.sin(r.wig * 50) * 0.12 * Math.min(1, r.wig * 4);
      if (r.hop > 0) { const u = r.hop / 0.2; y += Math.sin(u * Math.PI) * 0.15; sq -= Math.sin(u * Math.PI) * 0.06; }
      o.position.set(x, y, z); o.scale.setScalar(Math.max(0.001, sc));
      r.spr.scale.y = h * (1 + sq); r.spr.rotation.z = tilt;
      r.sh.scale.set(w * 0.85, 1, Math.min(r.fw, r.fh) * 0.8); r.sh.position.y = 0.03 - y;
      // 矢印バッジ
      r.badge.visible = onBoard;
      if (onBoard) {
        const ok = this.exitable ? this.exitable.has(id) : true;
        r.badge.material.map = ok ? BADGE_ON : BADGE_OFF;
        r.badge.position.set(0, h * 1.02 + 0.08 + (ok ? Math.abs(Math.sin(T * 5 + r.phase)) * 0.08 : 0), -0.05);
        r.badge.rotation.set(-PITCH, 0, [-Math.PI / 2, Math.PI, Math.PI / 2, 0][v.dir]);
      }
      if (r.crown) r.crown.position.set(0, h * 1.02 + 0.2, 0);
      // 背中に乗った子猫
      const nR = v.state === 'parked' ? Math.ceil(Math.min(1, v.count / v.cap) * r.riders.length) : 0;
      r.riders.forEach((m, k) => { m.visible = k < nR; if (m.visible) { m.material.map = this.kitTex[v.color][0]; m.scale.set(0.42, 0.42, 1); m.position.set((k - 1.5) * 0.22, h * 0.62 + Math.abs(Math.sin(T * 6 + k)) * 0.03, 0.08); } });
    }
    // 乗客の群衆
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sv = new THREE.Vector3(), pv = new THREE.Vector3();
    const cnt = this.crowd.map(fr => fr.map(() => 0));
    // walk: 0=座って待つ 1=よちよち歩く
    const put = (x, z, fx, fz, color, j, walk) => {
      const f = walk > 0.3 ? (Math.floor(T * 7 + hash(j) * 2) % 2) : 0, mesh = this.crowd[color][f];
      const c = cnt[color][f]; if (c >= this.crowdN) return;
      const ph = T * 11 + j * 1.3, bob = Math.abs(Math.sin(ph)) * 0.05 * walk;
      m4.compose(pv.set(x + (hash(j) - 0.5) * 0.05, 0.02 + bob, z + (hash(j + 3) - 0.5) * 0.05), q.setFromEuler(e.set(-PITCH, 0, Math.sin(ph) * 0.12 * walk)), sv.set(KS, KS * (1 - Math.abs(Math.sin(ph)) * 0.06 * walk), 1));
      mesh.setMatrixAt(c, m4); cnt[color][f] = c + 1;
    };
    // ループ内（回転しながら歩く）
    const NL = LOOP.N;
    for (let lane = 0; lane < LOOP.lanes; lane++) for (let k = 0; k < NL; k++) {
      const c = G.ring[lane * NL + k]; if (c < 0) continue;
      const u = ((k + G.offset) % NL) * LOOP.sp, lp = loopPoint(u), o = (lane - (LOOP.lanes - 1) / 2) * LOOP.laneW;
      put(lp.x - lp.tz * o, lp.z + lp.tx * o, lp.tx, lp.tz, c, lane * 997 + k, 1);
    }
    // 待機列（左→右の順に合流）
    const fd = this.feedDisp, feedMoving = Math.min(1, Math.abs(G.feed - fd) * 3);
    for (const sd of ['L', 'R']) {
      const i0 = sd === 'L' ? G.feed : Math.max(G.split, G.feed), i1 = sd === 'L' ? G.split : G.queue.length;
      const base = sd === 'L' ? fd : Math.max(G.split, fd);
      for (let i = i0; i < i1; i++) {
        const kk = i - base, rank = Math.floor(kk / FEED_LANES), lane = ((i % FEED_LANES) + FEED_LANES) % FEED_LANES;
        const sAlong = Math.max(0, Math.floor(kk / FEED_LANES) + (kk - Math.floor(kk)) ) * FEED_SP + 0.25;
        const p = feedPath(sd, sAlong), o = (lane - 1.5) * FEED_W; if (p.z < VIEW_TOP - 1.5) break;
        put(p.x - p.hz * o, p.z + p.hx * o, -p.hx, -p.hz, G.queue[i], i, (sd === 'L') === (G.feeding === 'L') ? feedMoving : 0);
      }
    }
    this.crowd.forEach((fr, ci) => fr.forEach((m, f) => { m.count = cnt[ci][f]; m.instanceMatrix.needsUpdate = true; }));
    // 乗りに行く子猫
    for (const f of this.flying) {
      let d = (f.t / f.dur) * f.L, i = 1, x = f.pts[0][0], z = f.pts[0][1];
      for (; i < f.pts.length; i++) { const A = f.pts[i - 1], B = f.pts[i], l = Math.hypot(B[0] - A[0], B[1] - A[1]); if (d <= l || i === f.pts.length - 1) { const u = l ? Math.min(1, d / l) : 1; x = A[0] + (B[0] - A[0]) * u; z = A[1] + (B[1] - A[1]) * u; break; } d -= l; }
      const end = f.t / f.dur > 0.85 ? (1 - (f.t / f.dur - 0.85) / 0.15) : 1, st = Math.sin(f.t * 24);
      f.obj.material.map = this.kitTex[f.obj.userData.color][Math.floor(f.t * 10) % 2]; f.obj.material.needsUpdate = true;
      f.obj.position.set(x, Math.abs(st) * 0.08, z); f.obj.rotation.set(-PITCH, 0, st * 0.15); f.obj.scale.set(KS * Math.max(0.05, end), KS * Math.max(0.05, end), 1);
    }
    // 駐車場
    for (let i = 0; i < 8; i++) {
      const S = this.slots[i], locked = i !== VIP && i >= G.open, id = G.slots[i];
      S.m.material = i === VIP ? M.vip : locked ? M.slotLock : M.slot;
      S.m.position.y = 0.075 + (i === VIP && this.vipMode ? Math.abs(Math.sin(T * 6)) * 0.08 : 0);
      S.sign.visible = (locked || i === VIP) && id < 0;
      const v = id >= 0 ? G.vehicles[id] : null, show = v && v.state === 'parked';
      S.badge.visible = !!show;
      if (show) { const key = v.count + '/' + v.cap + ':' + v.color; if (S.key !== key) { S.key = key; if (S.badge.material.map) S.badge.material.map.dispose(); S.badge.material.map = labelTex(v.count + '/' + v.cap, COLORS[v.color].dark, '#fff'); S.badge.material.needsUpdate = true; } }
      if (this.slotShake > 0) S.m.position.x = slotX(i) + Math.sin(this.slotShake * 60) * 0.06 * this.slotShake; else S.m.position.x = slotX(i);
    }
    if (this.slotShake > 0) this.slotShake = Math.max(0, this.slotShake - 0.03);
    if (!noDraw) renderer.render(scene, camera);
  }
  debugCam(x, z, d, pitchDeg = 40) { const p = pitchDeg * Math.PI / 180; camera.position.set(x, Math.sin(p) * d, z + Math.cos(p) * d); camera.lookAt(x, 0.3, z); }
  slotPick(x, z) { if (Math.abs(z - SLOT_Z) > SLOT_LEN / 2 + 0.1) return -1; for (let i = 0; i < 8; i++) if (Math.abs(x - slotX(i)) < SLOT_DX / 2) return i; return -1; }
}
