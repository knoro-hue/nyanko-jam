// =========================================================
//  ねこのイラスト（Canvasで手描き風に描く。3Dモデルは使わない）
//  ふわふわのギザギザ輪郭・まるい黒目・ほっぺ・ω口・上が色で顔とおなかが白
// =========================================================
const OUT = '#5b3f31', WHITE = '#fffaf3', PINK = '#ff9db3', EYE = '#2b1d16';

function rnd(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ふわふわの輪郭（毛先がギザギザの楕円）
function fluffPath(ctx, cx, cy, rx, ry, n, amp, seed, a0 = 0, a1 = Math.PI * 2, closed = true) {
  const r = rnd(seed);
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const a = a0 + (a1 - a0) * i / n;
    const k = 1 + (r() - 0.5) * amp * 0.5;
    const x = cx + Math.cos(a) * rx * k, y = cy + Math.sin(a) * ry * k;
    if (i === 0) { ctx.moveTo(x, y); continue; }
    const am = a - (a1 - a0) / n / 2, kk = 1 + amp * (0.7 + r() * 0.6);
    ctx.quadraticCurveTo(cx + Math.cos(am) * rx * kk, cy + Math.sin(am) * ry * kk, x, y);
  }
  if (closed) ctx.closePath();
}
function strokeOut(ctx, w) { ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.strokeStyle = OUT; ctx.lineWidth = w; ctx.stroke(); }
function furLines(ctx, cx, cy, rx, ry, color, w, seed, n = 9) {
  const r = rnd(seed); ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.globalAlpha = 0.55;
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2, d = 0.3 + r() * 0.6, x = cx + Math.cos(a) * rx * d, y = cy + Math.sin(a) * ry * d, l = (0.08 + r() * 0.08) * rx;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + l * 0.4, y + l * 0.5, x + l * 0.2, y + l); ctx.stroke();
  }
  ctx.globalAlpha = 1;
}
function ear(ctx, x, y, s, dir, color, inner = true, lw) {
  ctx.beginPath(); ctx.moveTo(x - s * 0.55, y + s * 0.35); ctx.quadraticCurveTo(x + dir * s * 0.05, y - s * 1.15, x + dir * s * 0.12, y - s * 0.95); ctx.quadraticCurveTo(x + dir * s * 0.45, y - s * 0.4, x + s * 0.6, y + s * 0.4); ctx.closePath();
  ctx.fillStyle = color; ctx.fill(); strokeOut(ctx, lw);
  if (inner) { ctx.beginPath(); ctx.moveTo(x - s * 0.25, y + s * 0.2); ctx.quadraticCurveTo(x + dir * s * 0.08, y - s * 0.75, x + dir * s * 0.1, y - s * 0.6); ctx.quadraticCurveTo(x + dir * s * 0.3, y - s * 0.2, x + s * 0.3, y + s * 0.25); ctx.closePath(); ctx.fillStyle = PINK; ctx.fill(); }
}
function eyes(ctx, pts, s, mood) {
  for (const [x, y] of pts) {
    if (mood === 'sleepy') { ctx.beginPath(); ctx.moveTo(x - s, y); ctx.quadraticCurveTo(x, y + s * 0.5, x + s, y); strokeOut(ctx, s * 0.45); }
    else if (mood === 'happy') { ctx.beginPath(); ctx.moveTo(x - s, y + s * 0.3); ctx.quadraticCurveTo(x, y - s * 0.9, x + s, y + s * 0.3); strokeOut(ctx, s * 0.45); }
    else { ctx.fillStyle = EYE; ctx.beginPath(); ctx.ellipse(x, y, s * 0.82, s, 0, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x - s * 0.28, y - s * 0.38, s * 0.34, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.arc(x + s * 0.3, y + s * 0.35, s * 0.14, 0, Math.PI * 2); ctx.fill(); }
  }
}
function blush(ctx, pts, s) {
  for (const [x, y] of pts) {
    ctx.fillStyle = 'rgba(255,140,165,.55)'; ctx.beginPath(); ctx.ellipse(x, y, s * 1.3, s * 0.75, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(230,90,120,.6)'; ctx.lineWidth = s * 0.18; for (let k = -1; k <= 1; k++) { ctx.beginPath(); ctx.moveTo(x + k * s * 0.5 - s * 0.15, y + s * 0.25); ctx.lineTo(x + k * s * 0.5 + s * 0.15, y - s * 0.25); ctx.stroke(); }
  }
}
function mouth(ctx, x, y, s, open) {
  ctx.fillStyle = PINK; ctx.beginPath(); ctx.moveTo(x - s * 0.45, y - s * 0.35); ctx.lineTo(x + s * 0.45, y - s * 0.35); ctx.lineTo(x, y + s * 0.05); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(x - s, y + s * 0.2); ctx.quadraticCurveTo(x - s * 0.5, y + s * 0.95, x, y + s * 0.2); ctx.quadraticCurveTo(x + s * 0.5, y + s * 0.95, x + s, y + s * 0.2); strokeOut(ctx, s * 0.28);
  if (open) { ctx.fillStyle = '#ff7f98'; ctx.beginPath(); ctx.ellipse(x, y + s * 0.75, s * 0.4, s * 0.35, 0, 0, Math.PI * 2); ctx.fill(); }
}
// しっぽ：曲線に沿って毛玉を重ねたふさふさしっぽ
function tail(ctx, p0, p1, p2, w, color, tip, lw) {
  const pt = t => [(1 - t) * (1 - t) * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0], (1 - t) * (1 - t) * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1]];
  const balls = []; for (let i = 0; i <= 9; i++) { const t = i / 9, [x, y] = pt(t); balls.push([x, y, w * (1 - t * 0.25), t > 0.78 ? tip : color]); }
  for (const [x, y, r] of balls) { fluffPath(ctx, x, y, r, r, 9, 0.35, (x * 7 + y) | 0); strokeOut(ctx, lw * 2); }
  for (const [x, y, r, c] of balls) { fluffPath(ctx, x, y, r, r, 9, 0.35, (x * 7 + y) | 0); ctx.fillStyle = c; ctx.fill(); }
}

// ---------- 正面（座り） ----------
// opts: { body, dark, mood:'awake'|'sleepy'|'happy', back:false, tailAng, kitten, extra }
export function drawFront(ctx, S, o) {
  const lw = S * 0.024, cx = S * 0.5, cy = S * 0.6, rx = S * 0.34, ry = S * 0.31, seed = o.seed || 7;
  // しっぽ（体の後ろ）
  const ta = o.tailAng || 0;
  if (o.back) tail(ctx, [cx, cy + ry * 0.55], [cx + S * 0.06 + ta * S * 0.16, cy - ry * 0.35], [cx + ta * S * 0.2, cy - ry * 0.95], S * 0.07, o.body, o.dark, lw);
  else tail(ctx, [cx + rx * 0.7, cy + ry * 0.75], [cx + rx * 1.25, cy + ry * 0.55], [cx + rx * 1.05 + ta * S * 0.08, cy - ry * 0.05], S * 0.06, o.body, o.dark, lw);
  // 耳
  ear(ctx, cx - rx * 0.6, cy - ry * 0.72, S * 0.15, -1, o.body, !o.back, lw);
  ear(ctx, cx + rx * 0.6, cy - ry * 0.72, S * 0.15, 1, o.body, !o.back, lw);
  // 体（白）
  fluffPath(ctx, cx, cy, rx, ry, 30, 0.12, seed); ctx.fillStyle = WHITE; ctx.fill();
  ctx.save(); fluffPath(ctx, cx, cy, rx, ry, 30, 0.12, seed); ctx.clip();
  // 色の模様（頭の上・背中）
  if (o.back) {
    fluffPath(ctx, cx, cy - ry * 0.12, rx * 1.15, ry * 1.0, 26, 0.18, seed + 3); ctx.fillStyle = o.body; ctx.fill();
    furLines(ctx, cx, cy - ry * 0.1, rx, ry * 0.8, o.dark, lw * 0.8, seed, 14);
  } else {
    fluffPath(ctx, cx, cy - ry * 0.62, rx * 1.12, ry * 0.75, 26, 0.18, seed + 3); ctx.fillStyle = o.body; ctx.fill();
    for (const sx of [-1, 1]) { fluffPath(ctx, cx + sx * rx * 0.95, cy + ry * 0.35, rx * 0.32, ry * 0.5, 14, 0.25, seed + 5 + sx); ctx.fillStyle = o.body; ctx.fill(); }
    // 白い顔とおでこのすじ
    fluffPath(ctx, cx, cy + ry * 0.12, rx * 0.62, ry * 0.5, 22, 0.16, seed + 9); ctx.fillStyle = WHITE; ctx.fill();
    ctx.beginPath(); ctx.ellipse(cx, cy - ry * 0.32, rx * 0.09, ry * 0.32, 0, 0, Math.PI * 2); ctx.fill();
    furLines(ctx, cx, cy - ry * 0.75, rx * 0.9, ry * 0.4, o.dark, lw * 0.8, seed, 8);
  }
  ctx.restore();
  fluffPath(ctx, cx, cy, rx, ry, 30, 0.12, seed); strokeOut(ctx, lw);
  // 前足
  if (!o.noFeet) for (const sx of [-1, 1]) { const fx = cx + sx * rx * 0.3 + (o.step || 0) * sx * S * 0.02, fy = cy + ry * 0.92 - Math.max(0, (o.step || 0) * sx) * S * 0.03; ctx.beginPath(); ctx.ellipse(fx, fy, S * 0.07, S * 0.045, 0, 0, Math.PI * 2); ctx.fillStyle = WHITE; ctx.fill(); strokeOut(ctx, lw * 0.8); }
  if (o.back) return;
  // 顔
  const ey = cy + ry * 0.02, es = S * 0.036;
  eyes(ctx, [[cx - rx * 0.36, ey], [cx + rx * 0.36, ey]], es, o.mood);
  blush(ctx, [[cx - rx * 0.62, ey + S * 0.06], [cx + rx * 0.62, ey + S * 0.06]], S * 0.035);
  mouth(ctx, cx, ey + S * 0.07, S * 0.026, o.mood === 'happy');
}

// ---------- 横向き（香箱座り / 走り） ----------
// W x H (W=1.4H)。右向きで描く。opts: { run: null|phase(0..1), tailAng, mood }
export function drawSide(ctx, W, H, o) {
  const lw = H * 0.024, seed = o.seed || 11, run = o.run != null;
  const ph = run ? o.run * Math.PI * 2 : 0;
  const bx = W * 0.47, by = run ? H * 0.6 - Math.abs(Math.sin(ph)) * H * 0.05 : H * 0.64, brx = W * (run ? 0.33 : 0.3), bry = H * (run ? 0.21 : 0.24);
  // しっぽ
  const ta = o.tailAng || 0;
  if (run) tail(ctx, [bx - brx * 0.85, by - bry * 0.2], [bx - brx * 1.3, by - bry * 0.9 + ta * H * 0.08], [bx - brx * 1.12 + ta * W * 0.06, by - bry * 1.85], H * 0.068, o.body, o.dark, lw);
  else tail(ctx, [bx - brx * 0.8, by + bry * 0.3], [bx - brx * 0.2, by + bry * 1.25], [bx + brx * 0.35 + ta * W * 0.02, by + bry * 0.95], H * 0.06, o.body, o.dark, lw);
  // 走るときの足（体の後ろ側）
  const leg = (x, a, back) => { const lx = x, ly = by + bry * 0.55, ex = lx + Math.sin(a) * H * 0.12, ey = ly + Math.cos(a) * H * 0.13; ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(ex, ey); ctx.lineCap = 'round'; ctx.strokeStyle = OUT; ctx.lineWidth = H * 0.11 + lw * 2; ctx.stroke(); ctx.strokeStyle = back ? '#efe6da' : WHITE; ctx.lineWidth = H * 0.11; ctx.stroke(); };
  if (run) { leg(bx - brx * 0.45, Math.sin(ph + Math.PI) * 0.75, true); leg(bx + brx * 0.5, Math.sin(ph) * 0.75, true); }
  // 体
  fluffPath(ctx, bx, by, brx, bry, 30, 0.13, seed); ctx.fillStyle = WHITE; ctx.fill();
  ctx.save(); fluffPath(ctx, bx, by, brx, bry, 30, 0.13, seed); ctx.clip();
  fluffPath(ctx, bx - brx * 0.05, by - bry * 0.45, brx * 1.1, bry * 0.85, 26, 0.2, seed + 2); ctx.fillStyle = o.body; ctx.fill();
  furLines(ctx, bx, by - bry * 0.5, brx * 0.9, bry * 0.5, o.dark, lw * 0.8, seed, 10);
  ctx.restore();
  fluffPath(ctx, bx, by, brx, bry, 30, 0.13, seed); strokeOut(ctx, lw);
  if (run) { leg(bx - brx * 0.3, Math.sin(ph) * 0.75, false); leg(bx + brx * 0.65, Math.sin(ph + Math.PI) * 0.75, false); }
  else for (const k of [0, 1]) { ctx.beginPath(); ctx.ellipse(bx + brx * (0.72 + k * 0.14), by + bry * 0.88, H * 0.06, H * 0.04, 0, 0, Math.PI * 2); ctx.fillStyle = WHITE; ctx.fill(); strokeOut(ctx, lw * 0.8); }
  // 頭（前・少し上）
  const hx = bx + brx * 0.78, hy = by - bry * (run ? 0.75 : 0.55), hr = H * 0.25;
  ear(ctx, hx - hr * 0.45, hy - hr * 0.62, H * 0.13, -1, o.body, true, lw);
  ear(ctx, hx + hr * 0.5, hy - hr * 0.6, H * 0.13, 1, o.body, true, lw);
  fluffPath(ctx, hx, hy, hr, hr * 0.9, 24, 0.13, seed + 4); ctx.fillStyle = WHITE; ctx.fill();
  ctx.save(); fluffPath(ctx, hx, hy, hr, hr * 0.9, 24, 0.13, seed + 4); ctx.clip();
  fluffPath(ctx, hx - hr * 0.1, hy - hr * 0.75, hr * 1.2, hr * 0.62, 20, 0.2, seed + 6); ctx.fillStyle = o.body; ctx.fill();
  fluffPath(ctx, hx - hr * 1.1, hy, hr * 0.5, hr * 0.9, 14, 0.2, seed + 8); ctx.fill();
  ctx.fillStyle = WHITE; ctx.beginPath(); ctx.ellipse(hx + hr * 0.18, hy - hr * 0.45, hr * 0.09, hr * 0.3, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  fluffPath(ctx, hx, hy, hr, hr * 0.9, 24, 0.13, seed + 4); strokeOut(ctx, lw);
  const es = H * 0.034, ey = hy + hr * 0.05;
  eyes(ctx, [[hx - hr * 0.1, ey], [hx + hr * 0.5, ey]], es, o.mood);
  blush(ctx, [[hx - hr * 0.35, ey + H * 0.06], [hx + hr * 0.75, ey + H * 0.06]], H * 0.03);
  mouth(ctx, hx + hr * 0.22, ey + H * 0.07, H * 0.024, false);
}

// ---------- キャンバス生成 ----------
const cache = new Map();
export function catCanvas(kind, body, dark, mood, frame = 0, size = 160) {
  const key = [kind, body, mood, frame, size].join('|');
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas');
  if (kind === 'side' || kind === 'run') { c.width = Math.round(size * 1.4); c.height = size; }
  else { c.width = size; c.height = size; }
  const ctx = c.getContext('2d');
  const tw = Math.sin(frame / 4 * Math.PI * 2);
  if (kind === 'front') drawFront(ctx, size, { body, dark, mood, tailAng: 0 });
  else if (kind === 'back') drawFront(ctx, size, { body, dark, back: true, tailAng: frame === 0 ? 0 : tw * 0.6, noFeet: false });
  else if (kind === 'frontRun') drawFront(ctx, size, { body, dark, mood: 'awake', tailAng: tw, step: tw });
  else if (kind === 'backRun') drawFront(ctx, size, { body, dark, back: true, tailAng: tw * 0.7, step: tw });
  else if (kind === 'side') drawSide(ctx, c.width, c.height, { body, dark, mood, tailAng: 0 });
  else if (kind === 'run') drawSide(ctx, c.width, c.height, { body, dark, mood: 'awake', run: frame / 4, tailAng: tw });
  else if (kind === 'kitten') drawFront(ctx, size, { body, dark, mood: 'awake', seed: 3 });
  else if (kind === 'kittenStep') drawFront(ctx, size, { body, dark, mood: 'awake', seed: 3, step: frame ? 1 : -1 });
  cache.set(key, c);
  return c;
}

// ---------- 右下のねこ（ぼくのねこ：茶白の長毛） ----------
const PET = { body: '#b08463', dark: '#6f4b33' };
function heart(ctx, x, y, s, col = '#ff7f9e') { ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(x, y + s * 0.35); ctx.bezierCurveTo(x - s, y - s * 0.3, x - s * 0.45, y - s, x, y - s * 0.45); ctx.bezierCurveTo(x + s * 0.45, y - s, x + s, y - s * 0.3, x, y + s * 0.35); ctx.fill(); }
export function drawPet(c, mood) {
  const S = c.width, ctx = c.getContext('2d'); ctx.clearRect(0, 0, S, S);
  const lw = S * 0.024;
  if (mood === 'tired') { // ぺしゃっと伏せて「つかれた…」
    ctx.save(); ctx.translate(0, S * 0.2); ctx.scale(1, 0.72); drawFront(ctx, S, { ...PET, mood: 'sleepy', noFeet: true, seed: 21 }); ctx.restore();
    ctx.strokeStyle = '#7d8597'; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(S * 0.83, S * 0.3, S * 0.06, 0.3, Math.PI * 1.7); ctx.stroke(); ctx.beginPath(); ctx.arc(S * 0.9, S * 0.22, S * 0.035, 0.3, Math.PI * 1.7); ctx.stroke();
    return;
  }
  const m = mood === 'love' ? 'happy' : mood === 'eat' ? 'happy' : 'awake';
  drawFront(ctx, S, { ...PET, mood: m, seed: 21 });
  if (mood === 'hello' || mood === 'love') { heart(ctx, S * 0.13, S * 0.36, S * 0.07); heart(ctx, S * 0.87, S * 0.3, S * 0.06); if (mood === 'love') heart(ctx, S * 0.8, S * 0.14, S * 0.05); }
  if (mood === 'happy') { // ウインク＋グッ
    ctx.fillStyle = WHITE; ctx.beginPath(); ctx.ellipse(S * 0.86, S * 0.4, S * 0.1, S * 0.11, 0, 0, Math.PI * 2); ctx.fill(); strokeOut(ctx, lw);
    ctx.fillStyle = '#ffd43b'; ctx.beginPath(); for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 - Math.PI / 2, r = i % 2 ? S * 0.03 : S * 0.07; ctx.lineTo(S * 0.15 + Math.cos(a) * r, S * 0.18 + Math.sin(a) * r); } ctx.fill();
  }
  if (mood === 'eat') { // おさかなを持ってごきげん
    ctx.save(); ctx.translate(S * 0.5, S * 0.83); ctx.fillStyle = '#7cc4ff'; ctx.beginPath(); ctx.ellipse(0, 0, S * 0.16, S * 0.07, 0, 0, Math.PI * 2); ctx.fill(); strokeOut(ctx, lw * 0.8);
    ctx.beginPath(); ctx.moveTo(S * 0.15, 0); ctx.lineTo(S * 0.25, -S * 0.07); ctx.lineTo(S * 0.25, S * 0.07); ctx.closePath(); ctx.fill(); strokeOut(ctx, lw * 0.8);
    ctx.fillStyle = EYE; ctx.beginPath(); ctx.arc(-S * 0.09, -S * 0.01, S * 0.015, 0, 7); ctx.fill(); ctx.restore();
    for (const sx of [-1, 1]) { ctx.beginPath(); ctx.ellipse(S * 0.5 + sx * S * 0.15, S * 0.82, S * 0.06, S * 0.05, 0, 0, 7); ctx.fillStyle = WHITE; ctx.fill(); strokeOut(ctx, lw * 0.8); }
    heart(ctx, S * 0.15, S * 0.3, S * 0.06);
  }
}
