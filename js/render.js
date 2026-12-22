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
// 起毛感：外側に少しずつ膨らませた殻を何枚か重ね、細かいノイズで穴をあけて毛先を表現（シェルファー）
function furify(m, shell, level) {
  m.onBeforeCompile = sh => {
    sh.uniforms.uShell = { value: shell }; sh.uniforms.uLevel = { value: level };
    sh.vertexShader = 'uniform float uShell;\nvarying vec3 vFurP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed += normal * uShell;\n vFurP = position;');
    sh.fragmentShader = 'uniform float uLevel;\nvarying vec3 vFurP;\nfloat furH(vec3 p){return fract(sin(dot(floor(p),vec3(127.1,311.7,74.7)))*43758.5453);}\n' + sh.fragmentShader
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n { float fac = abs(dot(normal, normalize(vViewPosition))); if (furH(vFurP * 46.0) < uLevel + fac * fac * 0.75) discard; }')
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= 1.0 + uLevel * 0.08;');
  };
  m.customProgramCacheKey = () => 'fur';
  return m;
}
const FUR = [[0.014, 0.15], [0.028, 0.35], [0.042, 0.55]];       // [膨らみ, 抜く割合]
const FUR_K = [[0.009, 0.2], [0.018, 0.45]];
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
// 香箱座り（おててナイナイ）の猫。走るときだけ足を出す
function buildCatGeo(size) {
  const L = SIZES[size].len * GRID.cell - 0.16, W = SIZES[size].wid * GRID.cell - 0.16;
  const col = [], dark = [], neu = [], open = [], closed = [], big = [];
  const WHITE = 0xffffff, BLACK = 0x2a1d17, PINK = 0xff9fb5, DARKLINE = 0x3a2a22;
  const ry = 0.2 + W * 0.13, rx = L * 0.42, rz = W * 0.47, by = ry * 0.98, top = by + ry;
  col.push(part(SPH, { p: [-L * 0.02, by, 0], s: [rx, ry, rz * 0.94] }));                           // ころんとした体
  col.push(part(SPH, { p: [-L * 0.2, by * 1.05, 0], s: [rx * 0.66, ry * 1.08, rz] }));               // ふっくらしたお尻
  { const g = part(SPH, { p: [-L * 0.04, by * 0.62, 0], s: [rx * 1.01, ry * 0.68, rz * 0.99] }, WHITE); neu.push(g); big.push(g); } // 白いおなか側（上は色の模様）
  for (const [dx, dy, k] of [[0.18, 0.85, 1], [0.27, 0.62, 0.7], [0.24, 1.15, 0.6]]) { const g = part(SPH, { p: [L * dx, by * dy, 0], s: [rx * 0.5 * k, ry * 0.72 * k, rz * 0.6 * k] }, WHITE); neu.push(g); big.push(g); } // ふわふわのむね毛
  const r = Math.min(0.42, W * 0.3 + 0.05), hx = L / 2 - r * 0.85, hy = top + r * 0.3;
  col.push(part(SPH, { p: [hx, hy, 0], s: [r * 0.96, r * 0.88, r * 1.06] }));                        // 大きな頭
  const tuft = new THREE.ConeGeometry(1, 1, 6);
  for (const z of [-1, 1]) {
    col.push(part(SPH, { p: [hx + r * 0.1, hy - r * 0.36, z * r * 0.72], s: [r * 0.34, r * 0.3, r * 0.34] }));       // ほっぺの毛
    for (const [a, k] of [[0.2, 1], [-0.35, 0.85], [0.75, 0.7]]) col.push(part(tuft, { p: [hx + r * 0.1, hy - r * 0.38 + a * r * 0.3, z * r * 1.02], s: [r * 0.13 * k, r * 0.3 * k, r * 0.1 * k], r: [z * (1.75 - a * 0.5), 0, 0] })); // ほっぺのふわ毛（ギザギザ）
  }
  for (let i = -2; i <= 2; i++) { const g = part(tuft, { p: [hx + r * 0.42, hy - r * 0.86, i * r * 0.2], s: [r * 0.12, r * 0.3, r * 0.1], r: [i * 0.25, 0, Math.PI * 0.82] }, WHITE); neu.push(g); big.push(g); } // 胸のふわ毛
  for (const [z, k] of [[0, 1], [-0.12, 0.7], [0.12, 0.7]]) col.push(part(tuft, { p: [hx - r * 0.05, hy + r * 0.86, z * r], s: [r * 0.07 * k, r * 0.22 * k, r * 0.06 * k], r: [z * 2, 0, -0.3] }));       // 頭のアホ毛
  { const g = part(SPH, { p: [hx + r * 0.3, hy - r * 0.42, 0], s: [r * 0.7, r * 0.44, r * 0.9] }, WHITE); neu.push(g); big.push(g); }  // 白い口まわり（目にはかからない）
  const cone = new THREE.ConeGeometry(r * 0.46, r * 0.98, 20), wh = new THREE.CylinderGeometry(0.006, 0.006, r * 0.8, 4);
  for (const z of [-1, 1]) {
    col.push(part(cone, { p: [hx - r * 0.12, hy + r * 0.84, z * r * 0.58], r: [z * 0.42, 0, -0.18] }));
    neu.push(part(cone, { p: [hx - r * 0.0, hy + r * 0.78, z * r * 0.55], r: [z * 0.42, 0, -0.18], s: [0.58, 0.7, 0.42] }, PINK));
    neu.push(part(SPH, { p: [hx + r * 0.66, hy - r * 0.2, z * r * 0.68], s: [r * 0.08, r * 0.1, r * 0.17] }, PINK));      // ほっぺ
    for (const a of [-0.25, 0.15]) neu.push(part(wh, { p: [hx + r * 0.85, hy - r * 0.3 + a * r * 0.3, z * r * 0.62], r: [Math.PI / 2 + z * a, 0, 0] }, BLACK));
    // ぱっちり目（出られる猫）
    open.push(part(SPH, { p: [hx + r * 0.84, hy + r * 0.16, z * r * 0.4], s: [r * 0.12, r * 0.17, r * 0.16] }, BLACK));      // まるい黒目
    open.push(part(SPH, { p: [hx + r * 0.95, hy + r * 0.22, z * r * 0.36], s: [r * 0.03, r * 0.045, r * 0.04] }, WHITE));  // 小さな光
    // うとうと目（塞がれている猫）
    closed.push(part(new THREE.TorusGeometry(r * 0.15, r * 0.035, 6, 14, Math.PI), { p: [hx + r * 0.86, hy + r * 0.16, z * r * 0.4], r: [0, Math.PI / 2, Math.PI] }, DARKLINE));
  }
  neu.push(part(SPH, { p: [hx + r * 0.94, hy - r * 0.12, 0], s: [r * 0.08, r * 0.065, r * 0.1] }, PINK));                 // 鼻
  for (const z of [-0.3, 0, 0.3]) dark.push(part(SPH, { p: [hx - r * 0.05, hy + r * 0.84, z * r], s: [r * 0.3, r * 0.05, r * 0.08] })); // おでこのしま
  for (let x = -L * 0.38; x < L * 0.08; x += 0.21) dark.push(part(SPH, { p: [x, top - 0.035, 0], s: [0.05, 0.03, rz * 0.62] }));       // 背中のしま
  // 体に巻きつけたしっぽ
  const tc = new THREE.CatmullRomCurve3([new THREE.Vector3(-L * 0.44, 0.14, 0), new THREE.Vector3(-L * 0.38, 0.1, rz * 0.8), new THREE.Vector3(-L * 0.05, 0.09, rz * 1.0), new THREE.Vector3(L * 0.2, 0.1, rz * 0.86)]);
  const tailSit = [part(new THREE.TubeGeometry(tc, 20, 0.075, 10, false))], tailSitTip = [part(SPH, { p: [L * 0.2, 0.1, rz * 0.86], s: [0.085, 0.08, 0.085] })];
  // 走るときのしっぽ（付け根が原点。ピンと立てて振る）
  const tr = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(-0.16, 0.12, 0), new THREE.Vector3(-0.24, 0.38, 0), new THREE.Vector3(-0.16, 0.62, 0)]);
  const tailRun = [part(new THREE.TubeGeometry(tr, 20, 0.08, 10, false))], tailRunTip = [part(SPH, { p: [-0.16, 0.62, 0], s: [0.095, 0.095, 0.095] })];
  // 背中の矢印
  const a = Math.min(0.26, W * 0.24);
  const arrow = part(new THREE.ExtrudeGeometry(arrowShape(a), { depth: 0.025, bevelEnabled: false }), { p: [-L * 0.16, top + 0.005, 0], r: [-Math.PI / 2, 0, 0] });
  const out = outlineGeo(merge([...col, ...big.map(noColor)]), 0.03); // 輪郭線は体の外形だけ（目や鼻には付けない）
  const leg = part(new THREE.CapsuleGeometry(0.075, 0.24, 4, 10), { p: [0, -0.17, 0] }, WHITE); // 走る足（付け根が原点）
  const tails = { sit: merge(tailSit), sitTip: merge(tailSitTip), sitOut: outlineGeo(merge([...tailSit, ...tailSitTip]), 0.024), run: merge(tailRun), runTip: merge(tailRunTip), runOut: outlineGeo(merge([...tailRun, ...tailRunTip]), 0.024), base: [-L * 0.4, by * 1.25] };
  return { tails, col: merge(col), dark: merge(dark), neu: merge(neu), open: merge(open), closed: merge(closed), out, arrow, leg, len: L, wid: W, top, legs: [[L * 0.22, rz * 0.48], [L * 0.22, -rz * 0.48], [-L * 0.28, rz * 0.5], [-L * 0.28, -rz * 0.5]], legY: 0.26 };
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
    neu.push(part(SPH, { p: [0.205, 0.32, z * 0.066], s: [0.02, 0.03, 0.03] }, B));         // 目
    neu.push(part(SPH, { p: [0.222, 0.33, z * 0.06], s: [0.007, 0.009, 0.009] }, W));       // ハイライト
    neu.push(part(SPH, { p: [0.17, 0.27, z * 0.035], s: [0.05, 0.035, 0.045] }, W));        // 口元
    neu.push(part(SPH, { p: [0.18, 0.285, z * 0.105], s: [0.012, 0.02, 0.032] }, P));       // ほっぺ
  }
  neu.push(part(SPH, { p: [0.215, 0.29, 0], s: [0.012, 0.01, 0.016] }, P));                // 鼻
  neu.push(part(SPH, { p: [0.11, 0.285, 0], s: [0.1, 0.085, 0.13] }, W));                   // 白い顔
  const belly = part(SPH, { p: [0.08, 0.13, 0], s: [0.075, 0.095, 0.1] }, W); neu.push(belly);  // おなか
  col.push(part(new THREE.CapsuleGeometry(0.03, 0.14, 4, 8), { p: [-0.17, 0.2, 0.02], r: [0, 0, 0.5] })); // しっぽ
  for (const z of [-0.05, 0, 0.05]) dark.push(part(SPH, { p: [0.05, 0.445, z], s: [0.06, 0.015, 0.016] }));
  for (const x of [-0.1, -0.02]) dark.push(part(SPH, { p: [x, 0.25, 0], s: [0.025, 0.02, 0.12] }));
  dark.push(part(SPH, { p: [-0.21, 0.27, 0.02], s: [0.035, 0.035, 0.035] }));
  return { col: merge(col), dark: merge(dark), neu: merge(neu), out: outlineGeo(merge([...col, noColor(belly)]), 0.012), foot: part(SPH, { s: [0.05, 0.03, 0.042] }, W) };
}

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
    this.CM = COLORS.map(c => ({ body: mat(new THREE.Color(c.body)), dark: mat(new THREE.Color(c.dark), { roughness: 0.45 }), fur: FUR.map(([o, l]) => furify(mat(new THREE.Color(c.body)), o, l)) }));
    this.NEUF = FUR.map(([o, l]) => furify(new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: GRAD }), o, l));
    this.GEO = { S: buildCatGeo('S'), M: buildCatGeo('M'), L: buildCatGeo('L') };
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
    // 乗客（インスタンス描画）
    const n = FEED_VISIBLE * 2 + LOOP.N * LOOP.lanes + 8;
    this.crowd = {
      col: new THREE.InstancedMesh(this.PG.col, mat(0xffffff), n),
      dark: new THREE.InstancedMesh(this.PG.dark, mat(0xffffff), n),
      neu: new THREE.InstancedMesh(this.PG.neu, M.neu, n),
      out: new THREE.InstancedMesh(this.PG.out, M.out, n), n,
      feet: new THREE.InstancedMesh(this.PG.foot, M.neu, n * 2),
    };
    
    this.crowdKeys = ['col', 'dark', 'neu', 'out'];
    this.crowd.feet.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(this.crowd.feet);
    for (const k of this.crowdKeys) { this.crowd[k].castShadow = k === 'col'; this.crowd[k].instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(this.crowd[k]); }
    for (const k of ['col', 'dark']) this.crowd[k].setColorAt(0, new THREE.Color(1, 1, 1));
  }

  // ---------- カメラ ----------
  fit() {
    const w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    const pitch = 50 * Math.PI / 180, dir = new THREE.Vector3(0, Math.sin(pitch), Math.cos(pitch));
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
      const g = this.GEO[v.size], obj = new THREE.Group(), inner = new THREE.Group(); obj.add(inner);
      const add = (geo, m, cast = true, parent = inner) => { const me = new THREE.Mesh(geo, m); me.castShadow = cast; me.receiveShadow = true; parent.add(me); return me; };
      const parts = { body: add(g.col, this.CM[v.color].body), dark: add(g.dark, this.CM[v.color].dark) };
      add(g.neu, M.neu); parts.fur = [];
      parts.open = add(g.open, M.neu, false); parts.closed = add(g.closed, M.neu, false); add(g.out, M.out, false);
      parts.arrow = add(g.arrow, M.arrow, false);
      { const T2 = g.tails, ts = new THREE.Group(), trn = new THREE.Group();
        add(T2.sit, this.CM[v.color].body, true, ts); add(T2.sitTip, this.CM[v.color].dark, true, ts); add(T2.sitOut, M.out, false, ts);
        parts.tailBody = [ts.children[0], trn]; inner.add(ts);
        const tb = add(T2.run, this.CM[v.color].body, true, trn), tt = add(T2.runTip, this.CM[v.color].dark, true, trn); add(T2.runOut, M.out, false, trn);
        trn.position.set(T2.base[0], T2.base[1], 0); trn.visible = false; inner.add(trn);
        tb.visible = tt.visible = false; trn.children[2].visible = false;
        // ふさふさのしっぽ：節をつなげて、付け根から先へ波が伝わるように動かす
        parts.tailSegs = []; let parent = trn;
        for (let k = 0; k < 7; k++) {
          const sg = new THREE.Group(); if (k) sg.position.set(0, 0.1, 0); parent.add(sg);
          const rad = 0.105 - k * 0.006, m = k === 6 ? this.CM[v.color].dark : this.CM[v.color].body;
          const ball = new THREE.Mesh(SPH, m); ball.scale.set(rad, rad * 1.15, rad); ball.position.y = 0.05; ball.castShadow = true; sg.add(ball);
          const ol = new THREE.Mesh(SPH, M.out); ol.scale.set(rad + 0.026, rad * 1.15 + 0.026, rad + 0.026); ol.position.y = 0.05; sg.add(ol);
          parts.tailSegs.push({ sg, ball, tip: k === 6 }); parent = sg;
        }
        parts.tailSit = ts; parts.tailRun = trn; parts.tailMats = [ts.children[0], ts.children[1], tb, tt]; }
      parts.legs = g.legs.map(([lx, lz]) => { const m = add(g.leg, M.neu); m.position.set(lx, g.legY, lz); m.visible = false; return m; });
      // 背中に乗った子猫（乗車人数に合わせて増える）
      parts.riders = [];
      const spots = [[-0.32, -0.2], [-0.32, 0.2], [-0.08, -0.22], [-0.08, 0.22], [0.12, 0], [-0.2, 0]];
      for (const [fx, fz] of spots) { const rg = new THREE.Group(); const m1 = new THREE.Mesh(this.PG.col, this.CM[v.color].body), m2 = new THREE.Mesh(this.PG.dark, this.CM[v.color].dark); rg.add(m1, m2, new THREE.Mesh(this.PG.neu, M.neu), new THREE.Mesh(this.PG.out, M.out)); rg.position.set(fx * g.len, g.top - 0.06, fz * g.wid); rg.scale.setScalar(0.85); rg.visible = false; inner.add(rg); parts.riders.push({ rg, m1, m2 }); }
      if (v.special) { const cr = new THREE.Group(); const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.19, 0.1, 16, 1, true), M.gold); cr.add(ring); for (let k = 0; k < 5; k++) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.13, 8), M.gold); const an = k / 5 * Math.PI * 2; c.position.set(Math.cos(an) * 0.17, 0.1, Math.sin(an) * 0.17); cr.add(c); } cr.position.set(g.len / 2 - 0.5, g.top + 0.42, 0); cr.traverse(m => m.castShadow = true); inner.add(cr); }
      scene.add(obj);
      const slotScale = Math.min(1, (SLOT_DX - 0.22) / g.wid, (SLOT_LEN - 0.25) / g.len);
      this.vehicles.set(v.id, { obj, inner, parts, g, slotScale, anim: null, drop: 0.25 + hash(i) * 0.5, wig: 0, hop: 0, phase: hash(i + 9) * 6, yaw: headingRot(v.ang), run: 0 });
    });
    this.syncAll();
  }
  setColor(id) { const r = this.vehicles.get(id), v = this.game.vehicles[id]; r.parts.body.material = this.CM[v.color].body; r.parts.dark.material = this.CM[v.color].dark; const tm = r.parts.tailMats; tm[0].material = tm[2].material = this.CM[v.color].body; tm[1].material = tm[3].material = this.CM[v.color].dark; for (const q of r.parts.tailSegs) q.ball.material = q.tip ? this.CM[v.color].dark : this.CM[v.color].body; for (const q of r.parts.riders) { q.m1.material = this.CM[v.color].body; q.m2.material = this.CM[v.color].dark; } r.wig = 0.4; }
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
    if (!obj) { obj = new THREE.Group(); const mb = new THREE.Mesh(this.PG.col, this.CM[0].body), md = new THREE.Mesh(this.PG.dark, this.CM[0].dark); mb.castShadow = true; obj.add(mb, md, new THREE.Mesh(this.PG.neu, M.neu), new THREE.Mesh(this.PG.out, M.out)); obj.userData.feet = [-1, 1].map(sd => { const f = new THREE.Mesh(this.PG.foot, M.neu); f.position.set(0.1, 0.02, sd * 0.06); obj.add(f); return f; }); obj.userData.mb = mb; obj.userData.md = md; scene.add(obj); }
    obj.userData.mb.material = this.CM[v.color].body; obj.userData.md.material = this.CM[v.color].dark; obj.visible = true;
    const sx = slotX(v.slot), door = SLOT_Z - 0.35;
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
    // 猫（ピース）
    for (const [id, r] of this.vehicles) {
      const v = G.vehicles[id], o = r.obj, a = r.anim, P = r.parts;
      let x = v.x, z = v.z, y = 0, ry = headingRot(v.ang), sc = 1, sy = 1, rz = 0, run = false;
      if (v.state === 'gone') { o.visible = false; continue; }
      if (!(a && a.type === 'drive' && a.depart && a.s >= 1)) o.visible = true;
      if (a && a.type === 'drive') {
        const s = Math.min(a.s, 0.9999), p = a.curve.getPointAt(s);
        x = p.x; z = p.z; ry = r.yaw; run = a.speed > 0.1 || a.s < 0.02;
        y = 0;
        rz = run ? 0.06 : 0;
        const k = a.depart ? 0 : Math.min(1, Math.max(0, (a.s - 0.82) / 0.18));
        sc = a.depart ? r.slotScale : 1 + (r.slotScale - 1) * k;
      } else if (a && a.type === 'lift') {
        const u = eio(a.t / a.dur); x = a.x0 + (a.x1 - a.x0) * u; z = a.z0 + (a.z1 - a.z0) * u; y = Math.sin(u * Math.PI) * 3.2; ry = a.a0 + (Math.PI / 2 - a.a0) * u; sc = 1 + (r.slotScale - 1) * u; run = true;
      } else if (v.state === 'parked' || v.state === 'departing') {
        x = slotX(v.slot); z = SLOT_Z; ry = Math.PI / 2; sc = r.slotScale;
        if (v.count >= v.cap) y = Math.abs(Math.sin(T * 16)) * 0.12;
      } else {
        sy = 1 + Math.sin(T * 2.4 + r.phase) * 0.02;                     // ゆっくり呼吸
        if (r.drop > 0) y = r.drop * r.drop * 26;
        if (a && a.type === 'bump') {
          const u = a.t / a.dur, off = (u < 0.45 ? eio(u / 0.45) : eio((1 - u) / 0.55)) * a.dist;
          x += Math.cos(v.ang) * off; z += Math.sin(v.ang) * off; run = u < 0.5;
          if (u > 0.4 && u < 0.6) { rz = 0.14; }
        }
      }
      if (!(a && a.type === 'drive')) r.yaw = ry;
      if (r.wig > 0) ry += Math.sin(r.wig * 50) * 0.1 * Math.min(1, r.wig * 4);
      if (r.hop > 0) { const u = r.hop / 0.2; y += Math.sin(u * Math.PI) * 0.15; sy *= 1 - Math.sin(u * Math.PI) * 0.06; }
      o.position.set(x, y, z); o.rotation.set(0, ry, 0); o.scale.setScalar(Math.max(0.001, sc));
      // 走るときは足を出して体を伸ばす／座っているときはおててナイナイ
      // 走り：対角の足が同時に出るトロット。体は持ち上がって上下に弾む
      const gp = T * 22 + r.phase;
      P.legs.forEach((m, i) => { m.visible = run; if (run) m.rotation.z = Math.sin(gp + ((i === 0 || i === 3) ? 0 : Math.PI)) * 0.75; });
      // 体全体：弾む・前後に波打つ（伸び縮み）・左右に揺れる
      r.inner.position.y = run ? 0.17 + Math.abs(Math.cos(gp)) * 0.07 : 0;
      r.inner.rotation.z = rz + (run ? Math.sin(gp * 2) * 0.08 : 0);
      r.inner.rotation.x = run ? Math.sin(gp) * 0.06 : 0;
      r.inner.scale.set(run ? 1.05 + Math.sin(gp * 2) * 0.06 : 1, run ? sy * (0.94 - Math.sin(gp * 2) * 0.05) : sy, 1);
      // しっぽ：走るとピンと立てて大きく振る／座っているときは巻きつけて先だけ時々ぴょこっ
      P.tailSit.visible = !run; P.tailRun.visible = run;
      if (run) {
        P.tailRun.rotation.set(0, 0, 0.42);   // 後ろへ傾けて立てる
        P.tailSegs.forEach((q, k) => { q.sg.rotation.x = Math.sin(T * 9 - k * 0.75) * 0.26; q.sg.rotation.z = 0.03 + Math.sin(T * 12 - k * 0.6) * 0.06; });
      }
      else { const tw = Math.max(0, Math.sin(T * 1.3 + r.phase * 3)); P.tailSit.rotation.y = Math.sin(T * 9 + r.phase) * 0.04 * tw; }
      const onBoard = v.state === 'board';
      const ok = onBoard && (this.exitable ? this.exitable.has(id) : true);
      P.arrow.visible = onBoard;
      if (onBoard) { P.arrow.material = ok ? M.arrow : M.arrowOff; P.arrow.position.y = ok ? 0.02 + Math.abs(Math.sin(T * 5 + r.phase)) * 0.05 : 0; }
      const awake = !onBoard || ok || run;
      P.open.visible = awake; P.closed.visible = !awake;
      const nR = v.cap ? Math.ceil(Math.min(1, (v.count) / v.cap) * P.riders.length) : 0;
      P.riders.forEach((q, i) => { q.rg.visible = i < nR; if (q.rg.visible) q.rg.position.y = r.g.top - 0.06 + Math.abs(Math.sin(T * 6 + i)) * 0.02; });
    }
    // 乗客の群衆
    const C = this.crowd, m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s3 = new THREE.Vector3(KIT, KIT, KIT), col = new THREE.Color();
    let n = 0;
    const fm = new THREE.Matrix4(), ft = new THREE.Matrix4();
    let nf = 0;
    // walk: 0=座って待つ 1=よちよち歩く
    const put = (x, z, fx, fz, color, j, walk) => {
      if (n >= C.n) return;
      const ph = T * 11 + j * 1.3, step = Math.sin(ph) * walk;
      const bob = Math.abs(Math.sin(ph)) * 0.035 * walk + (1 - walk) * Math.sin(T * 2 + j) * 0.004;
      m4.compose(new THREE.Vector3(x + (hash(j) - 0.5) * 0.05, 0.07 + bob, z + (hash(j + 3) - 0.5) * 0.05), q.setFromEuler(e.set(step * 0.16, Math.atan2(-fz, fx) + (hash(j + 7) - 0.5) * 0.4 * (1 - walk), 0, 'YXZ')), s3);
      for (const k of this.crowdKeys) C[k].setMatrixAt(n, m4);
      col.set(COLORS[color].body); C.col.setColorAt(n, col); C.dark.setColorAt(n, col.set(COLORS[color].dark));
      for (const sd of [-1, 1]) { ft.makeTranslation(0.1 + sd * step * 0.06, 0.02 + Math.max(0, sd * step) * 0.04, sd * 0.06); fm.multiplyMatrices(m4, ft); C.feet.setMatrixAt(nf++, fm); }
      n++;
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
    for (const k of this.crowdKeys) { C[k].count = n; C[k].instanceMatrix.needsUpdate = true; }
    C.feet.count = nf; C.feet.instanceMatrix.needsUpdate = true;
    for (const k of ['col', 'dark']) if (C[k].instanceColor) C[k].instanceColor.needsUpdate = true;
    // 飛び乗り中の乗客
    for (const f of this.flying) {
      let d = (f.t / f.dur) * f.L, i = 1, x = f.pts[0][0], z = f.pts[0][1], dx = 1, dz = 0;
      for (; i < f.pts.length; i++) { const A = f.pts[i - 1], B = f.pts[i], l = Math.hypot(B[0] - A[0], B[1] - A[1]); dx = B[0] - A[0]; dz = B[1] - A[1]; if (d <= l || i === f.pts.length - 1) { const u = l ? Math.min(1, d / l) : 1; x = A[0] + dx * u; z = A[1] + dz * u; break; } d -= l; }
      const end = f.t / f.dur > 0.85 ? (1 - (f.t / f.dur - 0.85) / 0.15) : 1;
      const st = Math.sin(f.t * 24); f.obj.position.set(x, 0.07 + Math.abs(st) * 0.06, z); f.obj.rotation.set(st * 0.18, Math.atan2(-dz, dx), 0, 'YXZ'); f.obj.userData.feet.forEach((ft, k) => { const sd = k ? 1 : -1; ft.position.x = 0.1 + sd * st * 0.07; ft.position.y = 0.02 + Math.max(0, sd * st) * 0.05; }); f.obj.scale.setScalar(KIT * Math.max(0.05, end));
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
