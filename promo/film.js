// The whole film as a function of time. render.js asks for one frame after another.
const THREE = require('three'), path = require('path'), url = require('url');
const Q = new URLSearchParams(location.search), TALL = Q.get('tall') === '1', W = TALL ? 1080 : 1920, H = TALL ? 1920 : 1080;
const INK = '#1a110c', DEEP = '#5a2206', ORANGE = '#ff6a00', PAPER = '#faf7f4';
const out = document.getElementById('out'); out.width = W; out.height = H;
const g = out.getContext('2d');

/* ---------- time helpers ---------- */
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, k) => a + (b - a) * k;
const inOut = (k) => (k < 0.5 ? 16 * k ** 5 : 1 - (-2 * k + 2) ** 5 / 2), outExpo = (k) => (k >= 1 ? 1 : 1 - 2 ** (-10 * k));
const run = (t, from, len, ease = inOut) => ease(clamp((t - from) / len));
// keys: [time, {values}, seconds the move takes (it ends at time)]
function pose(t, keys) {
  let now = { ...keys[0][1] };
  for (const [at, to, len = 1.2] of keys.slice(1)) { if (t < at - len) break; const k = run(t, at - len, len); for (const n in to) now[n] = lerp(now[n], to[n], k); }
  return now;
}
const mix = (a, b, k) => { const p = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)), x = p(a), y = p(b); return `rgb(${x.map((v, i) => Math.round(lerp(v, y[i], k))).join()})`; };

/* ---------- 3D ---------- */
const gl = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
gl.setPixelRatio(1); gl.setSize(W, H, false);
gl.toneMapping = THREE.NoToneMapping; gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(TALL ? 44 : 30, W / H, 0.1, 60);
{ // softboxes to reflect
  const room = new THREE.Scene(), box = (w, h, x, y, z, v) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(v, v * 0.96, v * 0.9), side: 2 })); m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m); };
  room.background = new THREE.Color(0.16, 0.13, 0.11);
  box(6, 3, 0, 6, 2, 9); box(2, 6, -7, 1, 3, 5); box(2, 6, 7, 2, 1, 7); box(8, 1, 0, 1, 8, 2);
  scene.environment = new THREE.PMREMGenerator(gl).fromScene(room, 0.03).texture;
}
const key = new THREE.DirectionalLight(0xfff1e4, 1.6);
key.position.set(-2.5, 5, 5); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 7; key.shadow.bias = -0.0006;
Object.assign(key.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5 }); scene.add(key);
const metal = (c, r = 0.35) => new THREE.MeshStandardMaterial({ color: c, metalness: 0.85, roughness: r, transparent: true });
function round(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0); s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2);
  s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI); s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
  return s;
}
function slab(w, h, d, r, mat, b = 0.012) {
  const geo = new THREE.ExtrudeGeometry(round(w - 2 * b, h - 2 * b, r), { depth: d - 2 * b, bevelSize: b, bevelThickness: b, bevelSegments: 4, curveSegments: 20 });
  geo.translate(0, 0, -(d - 2 * b) / 2);
  const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; return m;
}
function face(w, h, r, canvas) { // a flat picture with rounded corners
  const geo = new THREE.ShapeGeometry(round(w, h, r), 20), p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h + 0.5);
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = gl.capabilities.getMaxAnisotropy();
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, transparent: true })); m.tex = tex; return m;
}
const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const pcC = canvas(1600, 1000), phC = canvas(720, 1440), pc = pcC.getContext('2d'), ph = phC.getContext('2d');

const laptop = new THREE.Group(), lid = new THREE.Group();
{
  const deck = canvas(1400, 940), d = deck.getContext('2d');
  d.fillStyle = '#2a1c14'; d.fillRect(0, 0, 1400, 940);
  d.fillStyle = '#140c08'; d.beginPath(); d.roundRect(90, 60, 1220, 460, 16); d.fill();
  for (let r = 0; r < 6; r++) for (let c = 0, x = 104; x < 1290; c++) { const w = r === 5 && c === 3 ? 470 : r > 1 && r < 5 && c === 0 ? 120 + r * 18 : 78; d.fillStyle = '#33231a'; d.beginPath(); d.roundRect(x, 74 + r * 73, Math.min(w, 1296 - x), 63, 9); d.fill(); x += w + 9; }
  d.fillStyle = '#231710'; d.beginPath(); d.roundRect(440, 570, 520, 320, 20); d.fill();
  const base = slab(3.3, 2.2, 0.1, 0.13, metal('#3a281e')); base.rotation.x = -Math.PI / 2; base.position.set(0, -0.05, 1.1);
  const top = face(3.24, 2.14, 0.12, deck); top.material = new THREE.MeshStandardMaterial({ map: top.tex, metalness: 0.35, roughness: 0.55, transparent: true }); top.receiveShadow = true; top.rotation.x = -Math.PI / 2; top.position.set(0, 0.002, 1.1);
  const back = slab(3.3, 2.13, 0.055, 0.12, metal('#3a281e')); back.position.set(0, 1.065, -0.03);
  const rim = face(3.27, 2.1, 0.11, Object.assign(canvas(4, 4), {})); rim.material = new THREE.MeshBasicMaterial({ color: '#0c0705', transparent: true }); rim.position.set(0, 1.065, 0.0005);
  const scr = face(3.14, 1.9625, 0.05, pcC); scr.position.set(0, 1.085, 0.003); laptop.screen = scr;
  lid.add(back, rim, scr); laptop.add(base, top, lid);
}
function makePhone() {
  const p = new THREE.Group();
  const rim = face(0.83, 1.615, 0.1, canvas(4, 4)); rim.material = new THREE.MeshBasicMaterial({ color: '#0c0705', transparent: true }); rim.position.z = 0.0415;
  const scr = face(0.785, 1.57, 0.08, phC); scr.position.z = 0.043;
  p.add(slab(0.87, 1.655, 0.08, 0.11, metal(ORANGE, 0.28), 0.016), rim, scr); p.screen = scr; return p;
}
const phones = [makePhone(), makePhone(), makePhone()], phone = phones[0];
const logo = new THREE.Group();
{ // the app icon: two screens, one over the other
  const plate = (c) => new THREE.MeshStandardMaterial({ color: c, metalness: 0.1, roughness: 0.45, transparent: true });
  logo.back = slab(2.5, 2, 0.16, 0.12, plate(DEEP), 0.03); logo.front = new THREE.Group();
  const f = slab(2.5, 2, 0.16, 0.12, plate('#fffaf4'), 0.03), s = slab(2.1, 1.6, 0.05, 0.05, plate(ORANGE), 0.012); s.position.z = 0.09; logo.front.add(f, s); logo.add(logo.back, logo.front);
}
scene.add(laptop, ...phones, logo);
const fade = (o, a) => { o.visible = a > 0.002; o.traverse((m) => { if (m.material) m.material.opacity = a; }); };
const put = (o, p) => { o.position.set(p.x, p.y, p.z); o.rotation.set(p.rx, p.ry, p.rz); o.scale.setScalar(p.s ?? 1); };

/* ---------- pictures ---------- */
const img = {};
async function load() {
  const names = ['pc-home', 'pc-copied', 'pc-ask', 'pc-three', 'pc-chat', 'pc-viewer', 'desktop', 'desktop-files', 'phone-home', 'phone-filled', 'phone-full', 'demo-phone', 'demo-phone-open'];
  await Promise.all(names.map(async (n) => { const i = new Image(); i.src = url.pathToFileURL(path.join(__dirname, 'shots', n + '.png')).href; await i.decode(); img[n] = await createImageBitmap(i); }));
  const dir = path.join(path.dirname(require.resolve('@fontsource-variable/bricolage-grotesque/package.json')), 'files');
  const f = new FontFace('Brico', `url("${url.pathToFileURL(path.join(dir, 'bricolage-grotesque-latin-standard-normal.woff2')).href}")`, { weight: '200 800', stretch: '75% 100%' });
  document.fonts.add(await f.load());
}
// Demo desktop pixels (1920x1080) on the 16:10 laptop screen
const D = (x, y) => [x * (1000 / 1080) - 89, y * (1000 / 1080)];
const cover = (c, i) => c.drawImage(i, -89, 0, 1778, 1000);
function pointer(c, x, y, k = 1.5, press = 0) {
  c.save(); c.translate(x, y); c.scale(k * (1 - press * 0.15), k * (1 - press * 0.15));
  c.shadowColor = '#0006'; c.shadowBlur = 8; c.shadowOffsetY = 3;
  c.beginPath(); c.moveTo(0, 0); c.lineTo(0, 28); c.lineTo(7, 22); c.lineTo(12, 33); c.lineTo(17, 31); c.lineTo(12, 20); c.lineTo(21, 20); c.closePath();
  c.fillStyle = INK; c.fill(); c.shadowColor = 'transparent'; c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke(); c.restore();
}
function ring(c, x, y, t, at, r = 60, col = ORANGE) { const k = (t - at) / 0.6; if (k < 0 || k > 1) return; c.save(); c.globalAlpha = 1 - k; c.lineWidth = 9 * (1 - k) + 1; c.strokeStyle = col; c.beginPath(); c.arc(x, y, r * outExpo(k), 0, 7); c.stroke(); c.restore(); }
function finger(c, x, y, a, press = 0) { c.save(); c.globalAlpha = a; c.fillStyle = '#ffffffb0'; c.strokeStyle = '#ffffff'; c.lineWidth = 4; c.beginPath(); c.arc(x, y, 34 - press * 7, 0, 7); c.fill(); c.stroke(); c.restore(); }
const click = (t, ...at) => Math.max(0, ...at.map((a) => 1 - Math.abs(t - a) / 0.14));
const blend = (c, a, b, k, w, h) => { c.drawImage(a, 0, 0, w, h); if (k > 0) { c.globalAlpha = clamp(k); c.drawImage(b, 0, 0, w, h); c.globalAlpha = 1; } };

// Where the pointer goes on the demo desktop while the phone drives it
const drive = (t) => pose(t, [[26, { x: 1500, y: 860 }], [27.7, { x: 330, y: 285 }, 1.3], [30.4, { x: 330, y: 285 }, 0.1], [31.6, { x: 1290, y: 520 }, 1.1], [32.8, { x: 1420, y: 400 }, 1]]);
const OPEN = 28.1;
function desk(c, t, place) { place(img['desktop-files']); const k = run(t, OPEN, 0.45, outExpo); if (k > 0) { c.globalAlpha = k; place(img.desktop); c.globalAlpha = 1; } }

const PICK = 35.7;
function album(c, t, x, y, w, h) { c.drawImage(img['demo-phone'], x, y, w, h); const k = run(t, PICK, 0.35, outExpo) * (1 - run(t, 38, 0.35)); if (k > 0) { c.globalAlpha = k; c.drawImage(img['demo-phone-open'], x, y, w, h); c.globalAlpha = 1; } }
function drawPc(t) {
  const c = pc; c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1;
  if (t < 12) { cover(c, img.desktop); return; }
  if (t < 26) {
    const s = 1600 / 1120;
    if (t < 21.8) blend(c, img['pc-home'], img['pc-copied'], t > 15.5 ? 1 : 0, 1600, 1000); else blend(c, img['pc-home'], img['pc-ask'], run(t, 22.4, 0.25), 1600, 1000);
    const p = t < 21 ? pose(t, [[13, { x: 700, y: 560 }], [15.3, { x: 130, y: 340 }, 1.3], [17.5, { x: 420, y: 470 }, 1.2]]) : pose(t, [[21, { x: 420, y: 520 }], [24.4, { x: 697, y: 402 }, 1.2]]);
    ring(c, 130 * s, 340 * s, t, 15.5, 90); ring(c, 697 * s, 402 * s, t, 24.6, 90, INK);
    pointer(c, p.x * s, p.y * s, 1.7, click(t, 15.5, 24.6)); return;
  }
  if (t < 33) { desk(c, t, (i) => cover(c, i)); const p = drive(t), [x, y] = D(p.x, p.y); ring(c, x, y, t, 27.9, 70, '#fff'); ring(c, x, y, t, 28.05, 70, '#fff'); pointer(c, x, y, 1.9, click(t, 27.9, 28.05)); return; }
  if (t < 43) {
    c.drawImage(img['pc-viewer'], 0, 0, 1600, 1000); album(c, t, 585.7, 142.9, 428.6, 857.1);
    const p = pose(t, [[33, { x: 1250, y: 700 }], [35.4, { x: 800, y: 430 }, 1.2], [37.8, { x: 1330, y: 40 }, 1], [40, { x: 1250, y: 560 }, 1.4]]);
    ring(c, 800, 430, t, 35.6, 70, '#fff'); ring(c, 1330, 40, t, 37.95, 70); pointer(c, p.x, p.y, 1.9, click(t, 35.6, 37.95)); return;
  }
  if (t < 47) { c.drawImage(img['pc-chat'], 0, 0, 1600, 1000); return; }
  c.drawImage(img['pc-three'], 0, 0, 1600, 1000);
}
function drawPhone(t) {
  const c = ph; c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1;
  if (t < 12) { c.drawImage(img['phone-home'], 0, 0, 720, 1440); return; }
  if (t < 25) {
    c.drawImage(img[t > 19.3 ? 'phone-filled' : 'phone-home'], 0, 0, 720, 1440);
    ring(c, 360, 447, t, 19.2, 130); ring(c, 360, 560, t, 20.7, 130, '#fff');
    const p = pose(t, [[18, { x: 560, y: 900 }], [19.1, { x: 380, y: 450 }, 0.8], [20.6, { x: 380, y: 562 }, 0.8]]);
    finger(c, p.x, p.y, run(t, 18.3, 0.3) * (1 - run(t, 21.2, 0.4)), click(t, 19.2, 20.7)); return;
  }
  if (t < 33 || (t >= 47 && t < 51)) { // sideways, full screen
    const u = Math.min(t, 33); c.save(); c.translate(720, 0); c.rotate(Math.PI / 2);
    c.drawImage(img['phone-full'], 0, 0); if (t < 33) { desk(c, u, (i) => c.drawImage(i, 80, 0, 1280, 720)); c.drawImage(img['phone-full'], 1290, 622, 130, 88, 1290, 622, 130, 88); const p = drive(t), x = 80 + p.x / 1.5, y = p.y / 1.5; pointer(c, x, y, 1.3, click(t, 27.9, 28.05)); ring(c, x, y, t, 27.9, 70, '#fff'); finger(c, x + 14, y + 14, run(t, 26.3, 0.4) * 0.8, click(t, 27.9, 28.05)); }
    c.restore(); return;
  }
  album(c, t, 0, 0, 720, 1440);
  ring(c, 360, 482, t, 35.65, 150, '#fff'); // the same spot the laptop presses
}

/* ---------- moves ---------- */
const L0 = { x: 0, y: -1, z: 0, rx: 0.1, ry: 0, rz: 0, s: 1, lid: 0.28 };
const laptopKeys = TALL ? [
  [0, { ...L0, x: 0, y: -0.9, z: -5, ry: 0.5, lid: 1.45 }], [2.2, { lid: 0.24, z: -3.6 }, 2.2], [7, { ry: 0.3, z: -3 }, 4.5], [9.8, { z: -0.4, ry: 0.1, x: 0, y: -0.6 }, 2.2],
  [12.95, { x: 0, y: -1, z: -0.6, ry: 0.3, rx: 0.12 }, 0.01], [15, { x: 0.75, y: -1.1, ry: 0.1, z: 2.2 }, 2], [18.4, { x: 0, y: 0.05, z: -1.2, ry: -0.12 }, 1.2], [22.8, { x: 0, y: -0.9, z: 0.5, ry: 0.06 }, 1.3], [25.9, { z: 0.7, ry: -0.06 }, 3],
  [27, { x: 0, y: -0.27, z: -1, ry: -0.16 }, 1.1], [32.6, { ry: 0.1 }, 5], [34.4, { x: 0, y: -0.33, z: -0.7, ry: 0.2 }, 1.2], [38.8, { ry: 0.05 }, 4], [40.2, { x: 0, y: -0.1, z: -2.2, ry: 0.2 }, 1.2], [43.6, { y: -0.33, z: -0.7, ry: 0.14 }, 1], [46.8, { ry: -0.04 }, 3], [48, { x: 0, y: -0.45, z: -0.5, ry: 0 }, 1.2], [50.8, { z: 0 }, 2.6]] : [
  [0, { ...L0, x: 1.1, y: -1.1, z: -4.5, ry: -0.55, lid: 1.45 }], [2.2, { lid: 0.24, x: 1.3, z: -1.2 }, 2.2], [7, { x: 1.45, z: -0.7, ry: -0.32 }, 4.5], [9.8, { x: 0.6, z: 0, ry: -0.1 }, 2.2],
  [12.95, { x: 1.35, y: -1, z: 0.4, ry: -0.42, rx: 0.1 }, 0.01], [15, { x: 1.75, y: -1.38, z: 2.75, ry: -0.12, rx: 0.05 }, 2], [18.4, { x: -1.5, y: -1, z: -0.6, ry: 0.36, rx: 0.1 }, 1.2], [22.8, { x: 0.95, y: -1.35, z: 2.5, ry: -0.16, rx: 0.05 }, 1.3], [25.9, { ry: -0.06, z: 2.8 }, 3],
  [27, { x: 1.7, y: -0.75, z: -1.3, ry: -0.3, rx: 0.1 }, 1.1], [32.6, { ry: -0.14 }, 5], [34.4, { x: -0.2, y: -1.05, z: 0.2, ry: 0.26 }, 1.2], [38.8, { ry: 0.14 }, 4], [40.2, { x: -1.6, y: -0.95, z: -0.9, ry: 0.42 }, 1.2], [43.6, { x: 1.25, y: -1, z: 0.5, ry: -0.3 }, 1], [46.8, { ry: -0.12 }, 3], [48, { x: 0, y: -1.35, z: -0.6, ry: 0, rx: 0.12 }, 1.2], [50.8, { z: -0.1 }, 2.6]];
const P0 = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, s: 1 }, Q90 = Math.PI / 2;
const phoneKeys = TALL ? [
  [0, { ...P0, x: 3, y: -3, z: 2, ry: -1.4, rz: 0.4 }], [5.2, { x: 0.35, y: -0.9, z: 2.4, ry: -0.3, rz: 0.08, s: 0.9 }, 1.4], [7, { ry: -0.1, y: -0.8 }, 1.8], [9.8, { x: 0.3, y: -0.3, z: 2.9, ry: 0.1, rz: 0, s: 0.62 }, 2.2],
  [12.95, { x: 0, y: -5, z: 1, ry: 0.9 }, 0.01], [18.4, { x: 0, y: -1.5, z: 1.2, ry: 0.22, s: 1.15 }, 1.2], [21, { ry: -0.08 }, 2.4], [22.7, { y: -5, ry: -0.6 }, 1.1],
  [27, { x: 0, y: -1.55, z: 1.9, ry: 0.12, rx: -0.06, rz: Q90, s: 1.3 }, 1.2], [32.6, { ry: -0.12 }, 5], [34.4, { x: 0.1, y: -1.6, z: 1.2, ry: -0.25, rx: 0, rz: 0, s: 1.05 }, 1.2], [38.8, { ry: 0.05 }, 4], [40.2, { x: 0, y: -1.85, z: 0.9, ry: -0.3, s: 0.98 }, 1.2], [43.6, { x: 0, y: -1.6, z: 1.2, ry: 0.2, s: 1.05 }, 1], [46.8, { ry: -0.05 }, 3], [48, { x: -0.75, y: -1.75, z: 1.2, ry: 0.25, rz: Q90, s: 0.8 }, 1.2]] : [
  [0, { ...P0, x: 4.5, y: -1.6, z: 3, ry: -1.6, rz: 0.4 }], [5.2, { x: -1.15, y: -0.25, z: 2.4, ry: 0.42, rz: -0.07, s: 1 }, 1.4], [7, { ry: 0.24, x: -1.05 }, 1.8], [9.8, { x: -0.2, y: -0.15, z: 1.3, ry: 0.02, rz: 0 }, 2.2],
  [12.95, { x: 4.6, y: -0.2, z: 1.5, ry: -1 }, 0.01], [18.4, { x: 1.55, y: 0, z: 1.7, ry: -0.3, s: 1.3 }, 1.2], [21, { ry: -0.1 }, 2.4], [22.7, { x: 4.8, ry: -1 }, 1.1],
  [27, { x: 0.35, y: -0.75, z: 1.9, ry: 0.2, rx: -0.08, rz: Q90, s: 1.12 }, 1.2], [32.6, { ry: 0.05, y: -0.68 }, 5], [34.4, { x: 1.95, y: -0.2, z: 1.2, ry: -0.36, rx: 0, rz: 0, s: 1.12 }, 1.2], [38.8, { ry: -0.18 }, 4], [40.2, { x: 1.85, y: -0.25, z: 0.6, ry: -0.44 }, 1.2], [43.6, { x: -0.75, y: -0.35, z: 1.6, ry: 0.3, s: 1.05 }, 1], [46.8, { ry: 0.14 }, 3], [48, { x: -2.1, y: -0.9, z: 0.9, ry: 0.35, rz: Q90, s: 0.85 }, 1.2]];

/* ---------- type ---------- */
const face_ = (px, w = 700) => { g.font = `${w} ${px}px Brico`; g.letterSpacing = `${-px * 0.028}px`; };
// Lines rise out of an invisible edge, word after word, and leave the same way.
function say(t, from, to, lines, { x, y, px, color, align = 'left', w = 700, step = 0.07 }) {
  if (t < from || t > to + 0.5) return;
  g.save(); face_(px, w); g.fillStyle = color; g.textBaseline = 'alphabetic';
  let n = 0; const lh = px * 1.04;
  lines.forEach((line, i) => {
    const words = line.split(' '), sp = g.measureText(' ').width, all = g.measureText(line).width; let cx = align === 'center' ? x - all / 2 : x;
    for (const word of words) {
      const k = run(t, from + n * step, 0.7, outExpo), o = run(t, to, 0.45, (v) => v * v * v), base = y + i * lh, wd = g.measureText(word).width;
      g.save(); g.beginPath(); g.rect(cx - 10, base - px * 0.98, wd + 24, px * 1.26); g.clip(); g.fillText(word, cx, base + (1 - k) * px * 1.25 - o * px * 1.25); g.restore();
      cx += wd + sp; n++;
    }
  });
  g.restore();
}
const M = TALL ? 80 : 120, HEAD = TALL ? 118 : 116;
const head = (t, a, b, tall, wide, color, y) => say(t, a, b, TALL ? tall : wide, { x: M, y: y ?? (TALL ? 235 : 250), px: HEAD, color });

/* ---------- backgrounds: a panel wipes over the last one ---------- */
const floors = [[0, INK], [9.7, ORANGE], [12.8, PAPER], [26, ORANGE], [33.2, INK], [43, PAPER], [47.2, ORANGE], [51, INK], [52, ORANGE], [53, PAPER], [54.5, INK]];
function backdrop(t) {
  let c = floors[0][1];
  floors.forEach(([at, col], i) => {
    if (t < at) return; const cut = at >= 51 && at < 54, k = i && !cut ? run(t, at, 0.7) : 1;
    if (k >= 1) { c = col; g.fillStyle = c; g.fillRect(0, 0, W, H); } else { g.fillStyle = col; if (i % 2) g.fillRect(0, H * (1 - k), W, H * k + 1); else g.fillRect(W * (1 - k), 0, W * k + 1, H); }
  });
}
// soft shadow on nothing in particular, so the devices do not look cut out
function pool(o, w, h, a) { const v = new THREE.Vector3(0, 0, 0).applyMatrix4(o.matrixWorld).project(cam), x = (v.x + 1) * W / 2, y = (1 - v.y) * H / 2, k = Math.max(w, h); g.save(); g.translate(x, y); g.scale(w / k, h / k); const r = g.createRadialGradient(0, 0, 0, 0, 0, k); r.addColorStop(0, `rgba(26,17,12,${a})`); r.addColorStop(1, 'rgba(26,17,12,0)'); g.fillStyle = r; g.fillRect(-k, -k, 2 * k, 2 * k); g.restore(); }
const at3 = (o, x, y, z) => { const v = new THREE.Vector3(x, y, z).applyMatrix4(o.matrixWorld).project(cam); return [(v.x + 1) * W / 2, (1 - v.y) * H / 2]; };
const arc = (a, b, k, up) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k) - Math.sin(k * Math.PI) * up];

function card(x, y, w, h, tilt, draw) { g.save(); g.translate(x, y); g.rotate(tilt); g.shadowColor = '#1a110c55'; g.shadowBlur = 50; g.shadowOffsetY = 22; g.fillStyle = '#fff'; g.beginPath(); g.roundRect(-w / 2, -h / 2, w, h, 26); g.fill(); g.shadowColor = 'transparent'; draw(-w / 2, -h / 2); g.restore(); }

function frame(t) {
  drawPc(t); drawPhone(t); laptop.screen.tex.needsUpdate = true; for (const p of phones) p.screen.tex.needsUpdate = true;
  const show = t < 10.2 || (t > 12.8 && t < 51.05), lp = pose(t, laptopKeys), pp = pose(t, phoneKeys), breathe = Math.sin(t * 1.1) * 0.018;
  put(laptop, { ...lp, y: lp.y + breathe }); lid.rotation.x = lerp(-0.16, 1.5, clamp((lp.lid - 0.24) / 1.21));
  put(phone, { ...pp, y: pp.y - breathe * 1.4 });
  const leave = 1 - run(t, 50.5, 0.5); fade(laptop, show ? (t > 9.4 && t < 12.8 ? 1 - run(t, 9.4, 0.6) : leave) : 0); fade(phone, show ? (t > 9.4 && t < 12.8 ? 1 - run(t, 9.4, 0.6) : leave) : 0);
  [phones[1], phones[2]].forEach((p, i) => { // the other two people
    const k = run(t, 47.4 + i * 0.35, 1.1, outExpo); fade(p, t > 47.3 && t < 51.05 ? leave : 0);
    put(p, TALL ? { x: i ? 0 : 0.75, y: lerp(-6, i ? -2.42 : -1.75, k), z: 1.2, rx: 0, ry: i ? 0 : -0.25, rz: Q90, s: 0.8 } : { x: i ? 2.1 : 0, y: lerp(-5, i ? -0.9 : -0.98, k), z: i ? 0.9 : 2.3, rx: 0, ry: i ? -0.35 : 0, rz: Q90, s: 0.85 });
  });
  // logo: the two screens meet at 10 s, and again at the end
  const end = t > 54, a = end ? run(t, 54.6, 1.1, outExpo) : run(t, 9.7, 1, outExpo), gone = end ? 0 : run(t, 12.3, 0.6);
  fade(logo, (t > 9.65 && t < 13) || t > 54.6 ? 1 : 0);
  const sp = (1 - a) * 5, lx = end ? (TALL ? 0 : -2.05) : TALL ? 0 : -1.95, ly = end ? (TALL ? 0.95 : 0.35) : TALL ? 0.75 : 0.1;
  logo.back.position.set(-0.42 - sp, 0.42, -0.12); logo.front.position.set(0.42 + sp, -0.42, 0.12);
  put(logo, { x: lx, y: ly + gone * 6 + breathe, z: 0, rx: 0.12 - 0.05 * Math.sin(t), ry: (end ? 0.35 : -0.35) * Math.cos((t - (end ? 54.6 : 9.7)) * 0.55), rz: 0, s: (end ? 0.62 : 0.72) * (TALL ? 0.95 : 1) });
  const drift = Math.sin(t * 0.35) * 0.12;
  cam.position.set(drift, 0.35, 8.2); cam.lookAt(drift * 0.4, -0.05, 0); cam.updateMatrixWorld(); scene.updateMatrixWorld();

  g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; backdrop(t);
  const wide = TALL ? 0.62 : 1;
  if (laptop.visible) pool(laptop, 780 * wide * laptop.scale.x, 190 * wide, 0.34 * leave); if (phone.visible) pool(phone, 330 * wide, 420 * wide, 0.22 * leave);
  gl.render(scene, cam); g.drawImage(gl.domElement, 0, 0);

  /* story */
  head(t, 0.7, 3.7, ['Your laptop', 'is at home.'], ['Your laptop', 'is at home.'], PAPER);
  head(t, 4.4, 7.6, ['You are not.'], ['You are not.'], PAPER, TALL ? 235 : 250);
  { const o = { x: TALL ? W / 2 : 960, align: TALL ? 'center' : 'left', color: INK };
    say(t, 10.1, 12.3, ['DeskBridge'], { ...o, y: TALL ? 1270 : 560, px: TALL ? 190 : 172, w: 800 });
    say(t, 10.5, 12.3, TALL ? ['Free remote desktop', 'for Windows and Android'] : ['Free remote desktop', 'for Windows and Android'], { ...o, x: TALL ? W / 2 : 966, y: TALL ? 1390 : 650, px: TALL ? 62 : 54, w: 500, step: 0.04 }); }
  head(t, 13.6, 17, ['Copy once.'], ['Copy', 'once.'], INK);
  if (TALL) head(t, 18, 21.5, ['Paste once.'], [], INK); else say(t, 18, 21.5, ['Paste once.'], { x: 960, y: 170, px: 96, color: INK, align: 'center' });
  head(t, 22.8, 25.6, ['You approve', 'every person.'], ['You approve', 'every', 'person.'], INK);
  head(t, 26.9, 32.6, ['Your PC,', 'in your hand.'], ['Your PC,', 'in your hand.'], INK, TALL ? 235 : 230);
  if (TALL) head(t, 34, 38.6, ['Your phone,', 'on your PC.'], [], PAPER); else say(t, 34, 38.6, ['Your phone, on your PC.'], { x: M, y: 170, px: 96, color: PAPER });
  if (TALL) head(t, 39.6, 42.6, ['Sound travels', 'both ways.'], [], PAPER); else say(t, 39.6, 42.6, ['Sound travels both ways.'], { x: M, y: 170, px: 96, color: PAPER });
  head(t, 43.9, 46.8, ['Files and chat,', 'built in.'], ['Files', 'and chat,', 'built in.'], INK);
  say(t, 48, 50.3, TALL ? ['Three people', 'at once.'] : ['Three people at once.'], { x: W / 2, y: TALL ? 255 : 190, px: TALL ? 128 : 124, color: INK, align: 'center' });

  /* the message that carries both ID and password */
  if (t > 15.9 && t < 19.3) {
    const from = at3(lid, -1.05, 0.95, 0.05), to = at3(phone, 0, 0.35, 0.1), k = run(t, 17, 1.9), [x, y] = arc(from, to, k, TALL ? -60 : 190), z = run(t, 15.9, 0.45, outExpo) * (1 - run(t, 18.85, 0.35)) * (TALL ? 1.15 : 1);
    if (z > 0.01) { g.save(); g.translate(x, y); g.scale(z, z); g.translate(-x, -y); card(x, y, 460, 206, -0.05 + k * 0.09, (X, Y) => { g.fillStyle = INK; g.font = '600 34px Brico'; g.letterSpacing = '0px'; g.fillText('DeskBridge', X + 34, Y + 56); g.font = '400 34px Brico'; g.fillText('ID: 620 743 519', X + 34, Y + 108); g.fillText('Password: 7heaxqa3', X + 34, Y + 158); }); g.restore(); }
  }
  /* sound, drawn as the wave that leaves one device and reaches the other */
  if (t > 39.8 && t < 43.1) {
    const p = TALL ? at3(laptop, 0, 0, 1.9) : at3(lid, 1.5, 1.05, 0.1), q = TALL ? at3(phone, 0, 0.72, 0.1) : at3(phone, -0.45, 0.1, 0.1), A = run(t, 39.9, 0.7) * (1 - run(t, 42.6, 0.4)), dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy), nx = -dy / len, ny = dx / len;
    [[1, ORANGE, 0], [-1, PAPER, 1.7]].forEach(([dir, col, off], n) => {
      g.save(); g.strokeStyle = col; g.lineWidth = TALL ? 9 : 10; g.lineCap = 'round'; g.globalAlpha = A;
      for (let i = 0; i <= 26; i++) { const u = i / 26, amp = Math.sin(u * Math.PI) * (18 + 62 * Math.abs(Math.sin(u * 9 - dir * t * 7 + off) * Math.sin(u * 4 + t * 5 + off))) * (TALL ? 0.8 : 1), side = (n ? 1 : -1) * 90 * Math.sin(u * Math.PI);
        const X = lerp(p[0], q[0], u) + nx * side, Y = lerp(p[1], q[1], u) + ny * side; g.beginPath(); g.moveTo(X - nx * amp / 2, Y - ny * amp / 2); g.lineTo(X + nx * amp / 2, Y + ny * amp / 2); g.stroke(); }
      g.restore();
    });
  }
  /* a file crosses */
  if (t > 44.3 && t < 46.6) {
    const from = at3(lid, 0.6, 1.1, 0.05), to = at3(phone, 0, 0, 0.1), k = run(t, 44.7, 1.4), [x, y] = arc(from, to, k, TALL ? -40 : 210), z = run(t, 44.3, 0.4, outExpo) * (1 - run(t, 46, 0.4));
    if (z > 0.01) { g.save(); g.translate(x, y); g.scale(z, z); g.translate(-x, -y); card(x, y, 430, 124, 0.04 - k * 0.08, (X, Y) => { g.fillStyle = ORANGE; g.beginPath(); g.roundRect(X + 28, Y + 26, 56, 72, 9); g.fill(); g.fillStyle = INK; g.font = '600 32px Brico'; g.letterSpacing = '0px'; g.fillText('Thesis chapter 4', X + 108, Y + 58); g.font = '400 28px Brico'; g.fillStyle = '#66574d'; g.fillText('2.4 MB', X + 108, Y + 96); }); g.restore(); }
  }
  /* three words, three beats */
  const big = TALL ? 250 : 285, cy = H / 2 + big * 0.32;
  if (t >= 51 && t < 52) say(t, 50.9, 60, ['Free.'], { x: W / 2, y: cy, px: big * 1.25, color: PAPER, align: 'center', w: 800 });
  if (t >= 52 && t < 53) say(t, 51.9, 60, TALL ? ['Open', 'source.'] : ['Open source.'], { x: W / 2, y: cy - (TALL ? 120 : 0), px: big, color: INK, align: 'center', w: 800, step: 0.12 });
  if (t >= 53 && t < 55.3) say(t, 52.9, 54.4, TALL ? ['No', 'account.'] : ['No account.'], { x: W / 2, y: cy - (TALL ? 120 : 0), px: big, color: t > 54.5 ? ORANGE : INK, align: 'center', w: 800, step: 0.12 });
  if (t > 55) { const o = { x: TALL ? W / 2 : 880, align: TALL ? 'center' : 'left' };
    say(t, 55.2, 99, ['DeskBridge'], { ...o, y: TALL ? 1130 : 470, px: TALL ? 190 : 176, color: PAPER, w: 800 });
    say(t, 55.6, 99, ['For Windows and Android'], { ...o, x: o.x + (TALL ? 0 : 6), y: TALL ? 1230 : 560, px: TALL ? 64 : 60, color: PAPER, w: 500, step: 0.05 });
    say(t, 56.2, 99, ['Made by Husnain Ahmad'], { ...o, x: o.x + (TALL ? 0 : 6), y: TALL ? 1540 : 760, px: TALL ? 50 : 44, color: '#dccdc2', w: 500, step: 0.05 });
    say(t, 56.5, 99, ['husnainahmad.vercel.app'], { ...o, x: o.x + (TALL ? 0 : 6), y: TALL ? 1620 : 824, px: TALL ? 60 : 54, color: '#ff8a35', w: 700 }); }
  const dark = Math.max(1 - run(t, 0, 0.8), run(t, 59.3, 0.7)); if (dark > 0) { g.globalAlpha = dark; g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.globalAlpha = 1; }
}
window.ready = load();
window.grab = async (t, q = 0.95) => { frame(t); return Buffer.from(await (await new Promise((r) => out.toBlob(r, 'image/jpeg', q))).arrayBuffer()); };
