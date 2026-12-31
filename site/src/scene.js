// The laptop and the phone that travel down the page. One canvas, one scene;
// the chapters in index.html decide where the devices stand and what they show.
import * as THREE from 'three';
import './page.js';

const INK = '#1a110c', DEEP = '#5a2206', ORANGE = '#ff6a00', Q90 = Math.PI / 2;
const stage = document.querySelector('.stage'), view = stage.querySelector('canvas'), chapters = [...document.querySelectorAll('[data-chapter]')];
const still = matchMedia('(prefers-reduced-motion:reduce)').matches;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, k) => a + (b - a) * k, ease = (k) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
const span = (p, a, b) => ease(clamp((p - a) / (b - a)));

let gl;
try { gl = new THREE.WebGLRenderer({ canvas: view, alpha: true, antialias: true, powerPreference: 'high-performance' }); } catch { document.documentElement.classList.add('flat'); }
if (gl) start();

function start() {
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 1, 0.1, 60);
  { // softboxes for the metal to reflect
    const room = new THREE.Scene(), box = (w, h, x, y, z, v) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(v, v * 0.96, v * 0.9), side: 2 })); m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m); };
    room.background = new THREE.Color(0.16, 0.13, 0.11);
    box(6, 3, 0, 6, 2, 9); box(2, 6, -7, 1, 3, 5); box(2, 6, 7, 2, 1, 7); box(8, 1, 0, 1, 8, 2);
    scene.environment = new THREE.PMREMGenerator(gl).fromScene(room, 0.03).texture;
  }
  const key = new THREE.DirectionalLight(0xfff1e4, 1.6); key.position.set(-2.5, 5, 5); scene.add(key);

  /* ---------- models ---------- */
  const metal = (color, roughness = 0.35) => new THREE.MeshStandardMaterial({ color, metalness: 0.85, roughness });
  const canvas = (width, height) => Object.assign(document.createElement('canvas'), { width, height });
  function round(w, h, r) {
    const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
    s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Q90, 0); s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Q90);
    s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Q90, Math.PI); s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
    return s;
  }
  function slab(w, h, d, r, mat, b = 0.012) {
    const geo = new THREE.ExtrudeGeometry(round(w - 2 * b, h - 2 * b, r), { depth: d - 2 * b, bevelSize: b, bevelThickness: b, bevelSegments: 3, curveSegments: 12 });
    geo.translate(0, 0, -(d - 2 * b) / 2); return new THREE.Mesh(geo, mat);
  }
  function face(w, h, r, source) { // a flat picture, or a flat colour, with rounded corners
    const geo = new THREE.ShapeGeometry(round(w, h, r), 12), p = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h + 0.5);
    if (typeof source === 'string') return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: source }));
    const tex = new THREE.CanvasTexture(source); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex })); m.tex = tex; return m;
  }
  // A screen is two pictures, one fading over the other, and a pointer. The pictures are
  // sent to the graphics chip once, so moving the pointer costs nothing.
  const flat = (o) => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, ...o });
  function picture(w, h, paint) { const c = canvas(w, h); paint(c.getContext('2d')); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
  const arrowTex = picture(96, 128, (c) => {
    c.translate(12, 8); c.scale(3.1, 3.1); c.beginPath(); c.moveTo(0, 0); c.lineTo(0, 28); c.lineTo(7, 22); c.lineTo(12, 33); c.lineTo(17, 31); c.lineTo(12, 20); c.lineTo(21, 20); c.closePath();
    c.fillStyle = INK; c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke();
  });
  const fingerTex = picture(96, 96, (c) => { c.fillStyle = '#ffffffb0'; c.strokeStyle = '#fff'; c.lineWidth = 5; c.beginPath(); c.arc(48, 48, 42, 0, 7); c.fill(); c.stroke(); });
  const arrowMat = flat({ map: arrowTex }), fingerMat = flat({ map: fingerTex }), arrowGeo = new THREE.PlaneGeometry(1, 1); arrowGeo.translate(0.375, -0.4375, 0); // its tip is the origin
  const fingerGeo = new THREE.PlaneGeometry(1, 1);
  function screen(w, h, rad, z, share) {
    const o = new THREE.Group(), base = share ? new THREE.Mesh(share.base.geometry, share.base.material) : face(w, h, rad, '#1a110c'), over = new THREE.Mesh(base.geometry, share ? share.over.material : flat({ opacity: 0 }));
    over.position.z = 0.0015; const arrow = new THREE.Mesh(arrowGeo, arrowMat), tap = new THREE.Mesh(fingerGeo, fingerMat); arrow.position.z = tap.position.z = 0.004; arrow.visible = tap.visible = false; over.renderOrder = 1; arrow.renderOrder = tap.renderOrder = 2;
    o.add(base, over, arrow, tap); o.position.z = z; return Object.assign(o, { base, over, arrow, tap, w, h });
  }
  function show(sc, a, b = null, k = 0) {
    if (a && sc.base.material.map !== a) { sc.base.material.map = a; sc.base.material.color.set('#fff'); sc.base.material.needsUpdate = true; }
    if (b && sc.over.material.map !== b) { sc.over.material.map = b; sc.over.material.needsUpdate = true; }
    sc.over.visible = !!b && k > 0.002; sc.over.material.opacity = k;
  }
  const laptop = new THREE.Group(), lid = new THREE.Group();
  {
    const deck = canvas(1400, 940), d = deck.getContext('2d'), rect = (c, x, y, w, h, r) => { d.fillStyle = c; d.beginPath(); d.roundRect(x, y, w, h, r); d.fill(); };
    d.fillStyle = '#2a1c14'; d.fillRect(0, 0, 1400, 940); rect('#140c08', 90, 60, 1220, 460, 16);
    for (let r = 0; r < 6; r++) for (let c = 0, x = 104; x < 1290; c++) { const w = r === 5 && c === 3 ? 470 : r > 1 && r < 5 && c === 0 ? 120 + r * 18 : 78; rect('#33231a', x, 74 + r * 73, Math.min(w, 1296 - x), 63, 9); x += w + 9; }
    rect('#231710', 440, 570, 520, 320, 20);
    const base = slab(3.3, 2.2, 0.1, 0.13, metal('#3a281e')); base.rotation.x = -Q90; base.position.set(0, -0.05, 1.1);
    const top = face(3.24, 2.14, 0.12, deck); top.material = new THREE.MeshStandardMaterial({ map: top.tex, metalness: 0.35, roughness: 0.55 }); top.rotation.x = -Q90; top.position.set(0, 0.002, 1.1);
    const back = slab(3.3, 2.13, 0.055, 0.12, metal('#3a281e')); back.position.set(0, 1.065, -0.03);
    const rim = face(3.27, 2.1, 0.11, '#0c0705'); rim.position.set(0, 1.065, 0.0005);
    const scr = screen(3.14, 1.9625, 0.05, 0.004); scr.position.y = 1.085; laptop.screen = scr;
    const pool = canvas(128, 128), q = pool.getContext('2d'), fade = q.createRadialGradient(64, 64, 0, 64, 64, 64); fade.addColorStop(0, '#1a110c90'); fade.addColorStop(0.45, '#1a110c50'); fade.addColorStop(1, '#1a110c00'); q.fillStyle = fade; q.fillRect(0, 0, 128, 128);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 4.2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(pool), transparent: true, depthWrite: false })); shadow.rotation.x = -Q90; shadow.position.set(0, -0.16, 1.1); shadow.renderOrder = -1;
    lid.add(back, rim, scr); lid.rotation.x = -0.16; laptop.add(shadow, base, top, lid);
  }
  const phoneBody = slab(0.87, 1.655, 0.08, 0.11, metal(ORANGE, 0.28), 0.016), phoneRim = face(0.83, 1.615, 0.1, '#0c0705');
  function makePhone(share) { const p = new THREE.Group(), s = screen(0.785, 1.57, 0.08, 0.044, share), r = new THREE.Mesh(phoneRim.geometry, phoneRim.material); r.position.z = 0.0415; p.add(new THREE.Mesh(phoneBody.geometry, phoneBody.material), r, s); p.screen = s; return p; }
  const phone = makePhone(), phones = [phone, makePhone(phone.screen), makePhone(phone.screen)];

  // the message that carries the ID and the password
  const cardC = canvas(640, 300), cg = cardC.getContext('2d'), card = new THREE.Group(), cardFace = face(1.28, 0.6, 0.05, cardC);
  let written = '';
  function write(title, a, b) { const key = title + a + b; if (key === written) return; written = key; cg.fillStyle = '#fff'; cg.fillRect(0, 0, 640, 300); cg.fillStyle = INK; cg.font = '700 50px Bricolage'; cg.fillText(title, 46, 84); cg.font = '400 50px Bricolage'; cg.fillText(a, 46, 164); cg.fillText(b, 46, 236); cardFace.tex.needsUpdate = true; }
  cardFace.position.z = 0.021; card.add(slab(1.28, 0.6, 0.04, 0.05, new THREE.MeshStandardMaterial({ color: '#fff', roughness: 0.6 }), 0.006), cardFace);

  // the relay: a small box that is only asked for directions
  const relay = new THREE.Group();
  { const plate = (color) => new THREE.MeshStandardMaterial({ color, metalness: 0.1, roughness: 0.45 }), a = slab(0.8, 0.62, 0.16, 0.06, plate('#7a3512'), 0.02), b = slab(0.8, 0.62, 0.16, 0.06, plate('#fffaf4'), 0.02), c = slab(0.64, 0.46, 0.05, 0.03, plate(ORANGE), 0.01); a.position.set(-0.13, 0.13, -0.1); b.position.set(0.13, -0.13, 0.1); c.position.set(0.13, -0.13, 0.19); relay.add(a, b, c); }
  const [backPlate, whitePlate, orangePlate] = relay.children;
  // gates: frames the login has to pass through
  const gateGeo = (() => { const o = round(1.7, 1.5, 0.16); o.holes.push(round(1.42, 1.22, 0.08)); const g = new THREE.ExtrudeGeometry(o, { depth: 0.12, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2, curveSegments: 10 }); g.translate(0, 0, -0.06); return g; })();
  const gates = [0, 1, 2, 3, 4].map(() => { const m = new THREE.Mesh(gateGeo, new THREE.MeshStandardMaterial({ color: DEEP, metalness: 0.2, roughness: 0.45 })); scene.add(m); return m; }), dim = new THREE.Color('#6b3212'), lit = new THREE.Color(ORANGE);
  const STEP = 2.15, ROAD = new THREE.Vector3(0.74, 0, -0.67);
  // attacks: dark blocks that fly at the laptop and bounce off
  const SHOTS = 44, shots = new THREE.InstancedMesh(slab(0.2, 0.2, 0.2, 0.03, new THREE.MeshBasicMaterial({ color: '#fff' }), 0.012).geometry, new THREE.MeshStandardMaterial({ color: INK, roughness: 0.5 }), SHOTS); shots.frustumCulled = false;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
  const google = new THREE.Mesh(new THREE.SphereGeometry(0.3, 32, 20), new THREE.MeshStandardMaterial({ color: '#c9b7aa', roughness: 0.5 }));
  scene.add(shots, dome, google);
  const COUNT = 54, bit = slab(0.1, 0.1, 0.04, 0.02, new THREE.MeshBasicMaterial({ color: '#fff' }), 0.006), bits = new THREE.InstancedMesh(bit.geometry, bit.material, COUNT), spot = new THREE.Object3D();
  let ink = null; const tint = (dark) => { if (ink === dark) return; ink = dark; for (let i = 0; i < COUNT; i++) bits.setColorAt(i, new THREE.Color(i % 3 ? ORANGE : dark ? '#faf7f4' : DEEP)); bits.instanceColor.needsUpdate = true; };
  tint(true);
  bits.frustumCulled = false;
  const dotGeo = new THREE.SphereGeometry(0.018, 8, 6), DOTS = 36, dots = new THREE.InstancedMesh(dotGeo, new THREE.MeshBasicMaterial({ color: '#a88d7c' }), DOTS); dots.frustumCulled = false;
  scene.add(laptop, ...phones, card, relay, bits, dots);

  /* ---------- pictures ---------- */
  const tex = {}, fetchImage = async (n) => { const i = new Image(); i.src = `shots/${n}.webp`; await i.decode(); return i; };
  const PCW = 1280, PCH = 800;
  const onPc = (n, i, extra) => { tex[n] = picture(PCW, PCH, (c) => { c.drawImage(i, 0, 0, PCW, PCH); extra?.(c); }); };
  const onPhone = (n, i) => { tex[n] = picture(540, 1080, (c) => c.drawImage(i, 0, 0, 540, 1080)); };
  function onBoth(n, i, menu) { // the demo desktop, cropped on the laptop and sideways on the phone
    tex[n] = picture(PCW, PCH, (c) => c.drawImage(i, -71, 0, 1422, 800));
    tex[n + '-phone'] = picture(540, 1080, (c) => { c.translate(540, 0); c.rotate(Q90); c.fillStyle = '#000'; c.fillRect(0, 0, 1080, 540); c.drawImage(i, 60, 0, 960, 540); c.drawImage(menu, 967, 466, 98, 66); });
  }
  async function loadFirst() { const [a, b, m] = await Promise.all(['desktop-files', 'desktop', 'menu'].map(fetchImage)); onBoth('files', a, m); onBoth('open', b, m); for (const n in tex) gl.initTexture(tex[n]); }
  async function loadRest() {
    const get = (n) => fetchImage(n), jobs = [
      ...['pc-home', 'pc-copied', 'pc-ask', 'pc-three'].map((n) => async () => onPc(n, await get(n))),
      ...['phone-home', 'phone-filled', 'demo-phone', 'demo-phone-open'].map((n) => async () => onPhone(n, await get(n))),
      ...['demo-phone', 'demo-phone-open'].map((n) => async () => { const [v, i] = await Promise.all([get('pc-viewer'), get(n)]); onPc('viewer-' + n, v, (c) => c.drawImage(i, 468.6, 114.3, 342.8, 685.7)); }),
    ];
    for (const job of jobs) { const had = new Set(Object.keys(tex)); await job(); for (const n in tex) if (!had.has(n)) gl.initTexture(tex[n]); dirty = true; await new Promise((r) => setTimeout(r, 30)); } // one at a time, so scrolling stays smooth
  }

  /* ---------- what the screens show ---------- */
  const desk = { x: 0.62, y: 0.7, open: 0, want: 0, own: false }; // the shared pointer on the demo desktop, 0 to 1
  const L = laptop.screen, F = phone.screen;
  const aimPc = (x, y) => { L.arrow.visible = true; L.arrow.position.x = (x / PCW - 0.5) * L.w; L.arrow.position.y = (0.5 - y / PCH) * L.h; L.arrow.scale.set(0.114, 0.152, 1); };
  function drawDesktop() {
    show(L, tex.files, tex.open, desk.open); aimPc(desk.x * 1422 - 71, desk.y * 800);
    show(F, tex['files-phone'], tex['open-phone'], desk.open);
    const u = 1 - desk.y, w = (60 + desk.x * 960) / 1080;
    for (const p of phones) { const a = p.screen.arrow; a.visible = true; a.position.x = (u - 0.5) * F.w; a.position.y = (0.5 - w) * F.h; a.rotation.z = -Q90; a.scale.set(0.054, 0.072, 1); }
  }
  const path = (p, a, b, from, to) => { const k = span(p, a, b); return [lerp(from[0], to[0], k), lerp(from[1], to[1], k)]; };
  function draw(n, p) {
    F.tap.visible = false;
    if (n === 'hero' || n === 'pc' || n === 'path') return drawDesktop();
    if (n === 'data') return drawDesktop();
    if (n === 'gates') { drawDesktop(); for (const o of phones) o.screen.arrow.visible = false; return show(F, tex['phone-filled']); }
    if (n === 'end') return;
    if (n === 'attack') { show(L, tex['pc-home']); L.arrow.visible = false; return; }
    if (n === 'people') { drawDesktop(); L.arrow.visible = false; return show(L, tex['pc-three']); }
    for (const o of phones) o.screen.arrow.visible = false;
    const u = PCW / 1120;
    if (n === 'copy') { show(L, tex[p > 0.5 ? 'pc-copied' : 'pc-home']); const [x, y] = path(p, 0.05, 0.45, [700, 560], [130, 342]); aimPc(x * u, y * u); show(F, tex['phone-home']); }
    if (n === 'paste') {
      show(L, tex['pc-copied']); L.arrow.visible = false; show(F, tex[p > 0.62 ? 'phone-filled' : 'phone-home']);
      const [x, y] = path(p, 0.42, 0.6, [430, 720], [285, 336]), [, z] = path(p, 0.68, 0.85, [0, 0], [0, 84]);
      F.tap.visible = p > 0.42; F.tap.position.x = (x / 540 - 0.5) * F.w; F.tap.position.y = (0.5 - (y + z) / 1080) * F.h; F.tap.scale.setScalar(0.085);
    }
    if (n === 'allow') { show(L, tex['pc-home'], tex['pc-ask'], span(p, 0, 0.12)); const [x, y] = path(p, 0.2, 0.65, [420, 540], [697, 404]); aimPc(x * u, y * u); show(F, tex['phone-filled']); }
    if (n === 'phone') {
      const open = span(p, 0.42, 0.5) * (1 - span(p, 0.9, 0.98)), [x, y] = path(p, 0.05, 0.38, [1010, 600], [650, 344]);
      show(L, tex['viewer-demo-phone'], tex['viewer-demo-phone-open'], open); aimPc(x, y); show(F, tex['demo-phone'], tex['demo-phone-open'], open);
    }
  }

  /* ---------- where things stand ---------- */
  const P = (x, y, z, rx, ry, rz, s = 1) => ({ x, y, z, rx, ry, rz, s });
  const away = (x) => P(x, -4.5, 0, 0, 0, Q90, 0.8);
  const wide = {
    hero: { l: P(1.5, -1.42, 0, 0.1, -0.26, 0, 1.06), p: P(0.32, -0.88, 2.3, -0.06, 0.2, Q90, 1) },
    copy: { l: P(1.95, -1.3, 2.2, 0.05, -0.2, 0), p: P(4.6, -0.3, 1.5, 0, -1, 0) },
    paste: { l: P(1.35, -0.85, -1.6, 0.08, 0.3, 0), p: P(2.05, -0.12, 2.1, 0, -0.22, 0, 1.3) },
    allow: { l: P(1.35, -1.3, 2, 0.05, -0.16, 0), p: P(4.6, -0.3, 1.5, 0, -1, 0) },
    pc: { l: P(1.75, -0.5, -1.4, 0.1, -0.3, 0), p: P(0.95, -0.62, 2.1, -0.06, 0.16, Q90, 1.3) },
    phone: { l: P(-1.85, -1, -0.5, 0.1, 0.32, 0), p: P(-0.12, -0.5, 2.5, 0, -0.14, 0, 0.95) },
    people: { l: P(1.5, -0.85, -0.9, 0.12, -0.1, 0), p: P(0.1, -0.72, 0.9, 0, 0.35, Q90, 0.8), a: P(1.32, -0.78, 2.2, 0, 0, Q90, 0.8), b: P(3, -0.72, 0.6, 0, -0.35, Q90, 0.85) },
    path: { l: P(0.85, -1.35, -2.2, 0.12, 0.42, 0, 0.88), p: P(2.95, -0.6, 0, 0, -0.35, Q90, 0.85), r: P(1.75, 1.05, -0.6, 0.1, -0.2, 0, 0.9) },
    gates: { l: P(0, 0, 0, 0, 0, 0), p: P(0, 0, 0, 0, 0, 0) },
    attack: { l: P(1.75, -1.05, -0.5, 0.1, -0.24, 0), p: P(5, -0.6, 0, 0, -0.4, Q90, 0.85) },
    data: { l: P(0.95, -1.3, -2, 0.12, 0.36, 0, 0.86), p: P(3, -0.62, 0, 0, -0.35, Q90, 0.85), r: P(1.3, 1.12, -0.6, 0.1, -0.2, 0, 0.72) },
    end: { l: P(1, -6, -1, 0, 0, 0), p: P(3, -6, 0, 0, 0, Q90), r: P(1.75, 0.1, 0.2, 0.12, -0.35, 0, 2.5) },
  };
  const tall = {
    hero: { l: P(0.18, -2.75, -0.9, 0.1, -0.2, 0, 0.8), p: P(-0.42, -2.36, 1.1, -0.06, 0.2, Q90, 0.72) },
    copy: { l: P(0.62, -2, 0.7, 0.08, -0.1, 0), p: P(3, -2, 1, 0, -1, 0) },
    paste: { l: P(-0.3, -0.95, -2.6, 0.12, 0.2, 0), p: P(0.35, -1.55, 1.5, 0, -0.18, 0, 1) },
    allow: { l: P(0, -1.9, 0, 0.08, 0.04, 0, 0.95), p: P(3, -2, 1, 0, -1, 0) },
    pc: { l: P(0, -2.05, -2, 0.1, -0.12, 0), p: P(0, -2.25, 1.2, -0.06, 0.1, Q90, 1) },
    phone: { l: P(-0.1, -2.1, -1.9, 0.1, 0.18, 0), p: P(0.55, -1.95, 1.2, 0, -0.22, 0, 0.72) },
    people: { l: P(0, -1.75, -1.9, 0.12, 0, 0), p: P(-0.62, -1.92, 0.9, 0, 0.25, Q90, 0.62), a: P(0, -2.42, 1.3, 0, 0, Q90, 0.62), b: P(0.62, -1.92, 0.9, 0, -0.25, Q90, 0.62) },
    path: { l: P(-0.62, -2.05, -1.6, 0.12, 0.3, 0, 0.62), p: P(0.8, -2.05, 0, 0, -0.3, Q90, 0.62), r: P(0.1, -0.12, -0.6, 0.1, -0.2, 0, 0.7) },
    gates: { l: P(0, 0, 0, 0, 0, 0), p: P(0, 0, 0, 0, 0, 0) },
    attack: { l: P(0, -2.35, -1.5, 0.1, -0.12, 0, 0.9), p: P(4, -2, 0, 0, 0, Q90, 0.62) },
    data: { l: P(-0.62, -2.5, -1.6, 0.12, 0.3, 0, 0.62), p: P(0.8, -2.45, 0, 0, -0.3, Q90, 0.62), r: P(-0.35, -0.72, -0.6, 0.1, -0.2, 0, 0.5) },
    end: { l: P(0, -7, -1, 0, 0, 0), p: P(1, -7, 0, 0, 0, Q90), r: P(0, -1.55, 0.2, 0.12, -0.3, 0, 1.5) },
  };
  let W = 1, H = 1, narrow = false, poses = wide, ratio = Math.min(devicePixelRatio || 1, 2), dirty = true;
  function size() {
    W = stage.clientWidth; H = stage.clientHeight; narrow = W / H < 0.95; poses = narrow ? tall : wide;
    cam.fov = narrow ? 44 : W / H < 1.5 ? 30 * Math.min(1.5, 1.5 / (W / H)) : 30; cam.aspect = W / H; cam.updateProjectionMatrix();
    gl.setPixelRatio(ratio); gl.setSize(W, H, false); dirty = true;
  }
  new ResizeObserver(size).observe(stage);

  const names = chapters.map((c) => c.dataset.chapter), rails = chapters.map((c) => c.parentElement.querySelector('.rail'));
  // How far down the story we are: whole numbers are chapters, fractions are the way to the next one.
  function read() {
    for (let i = 0; i < chapters.length; i++) {
      const r = chapters[i].getBoundingClientRect(), hold = r.height - H;
      if (r.top > 0 && i === 0) return [0, 0];
      if (-r.top <= hold) return [i, hold > 0 ? clamp(-r.top / hold) : 0];
      if (r.bottom > 0) return i + 1 < chapters.length && rails[i] === rails[i + 1] ? [i + 1 - r.bottom / H, 1] : [i, 1]; // the film and the questions stand between two walks
    }
    return [chapters.length - 1, 1];
  }
  const between = (a, b, k) => { const o = {}; for (const n in a) o[n] = lerp(a[n], b[n], k); return o; };
  const put = (o, p, tx = 0, ty = 0) => { o.position.set(p.x, p.y, p.z); o.rotation.set(p.rx + ty, p.ry + tx, p.rz); o.scale.setScalar(p.s); };

  /* ---------- one pointer, two screens ---------- */
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(), tilt = { x: 0, y: 0, tx: 0, ty: 0 };
  function touch(e, press) {
    const r = view.getBoundingClientRect(); mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    if (!still && e.pointerType === 'mouse') { tilt.tx = mouse.x * 0.05; tilt.ty = -mouse.y * 0.03; dirty = true; }
    const n = names[Math.round(cur.s)]; let on = false;
    if ((n === 'hero' || n === 'pc') && !e.target.closest?.('a,button,summary')) {
      ray.setFromCamera(mouse, cam); const hit = ray.intersectObjects([F.base, L.base], false)[0];
      if (hit) {
        on = true; desk.own = true;
        if (hit.object === L.base) { desk.x = clamp((hit.uv.x * 1280 + 71) / 1422); desk.y = 1 - hit.uv.y; } else { desk.x = clamp(((1 - hit.uv.y) * 1080 - 60) / 960); desk.y = 1 - hit.uv.x; }
        if (press) { if (desk.x > 0.06 && desk.x < 0.38 && desk.y > 0.22 && desk.y < 0.31) desk.want = 1; else if (desk.want && desk.x > 0.8 && desk.y < 0.16) desk.want = 0; }
        dirty = true;
      }
    }
    document.documentElement.style.cursor = on && e.pointerType === 'mouse' ? 'none' : '';
  }
  addEventListener('pointermove', (e) => { if (seen && e.pointerType === 'mouse') touch(e); }, { passive: true });
  addEventListener('click', (e) => { if (seen) touch(e, true); });

  /* ---------- the loop: draws only while something moves ---------- */
  const labels = Object.fromEntries([...stage.querySelectorAll('[data-label]')].map((l) => [l.dataset.label, l]));
  const road = (p) => { const x = lerp(-0.2, 4.3, clamp(p)); return x - (0.55 * Math.sin(x * Math.PI * 2)) / (Math.PI * 2); }; // slows down inside each gate, never stops
  let attack = null, hitAt = -1e9, route = 'direct';
  const KINDS = { guess: [9, 0.24], replay: [1, 0, ['Login', 'recorded at 9:41', 'played again']], swap: [1, 0, ['Your key', '(not really)', 'c0de c0de c0de']], website: [1, 0, ['free-gifts.example', 'would like to talk', 'to DeskBridge']], flood: [44, 0.045, null, 0.75], junk: [16, 0.09, null, 1.2], name: [1, 0, ['Device name:', '<script>', 'open(door)']], steal: [1, 0, ['Relay, I am', '620 743 519', 'Trust me.']] };
  addEventListener('attack', (e) => { attack = KINDS[e.detail]; hitAt = performance.now(); dirty = true; });
  addEventListener('route', (e) => { route = e.detail; dirty = true; });
  const gateItems = [...document.querySelectorAll('.gate li')]; let gateAt = -1;
  const cur = { s: 0, p: 0 }, v = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
  let seen = true, last = 0, shown = '', slow = 0, frames = 0, born = 0;
  const label = (n, x, y, z, a) => { const l = labels[n]; if (!l) return; v.set(x, y, z).project(cam); l.style.opacity = a; l.style.transform = `translate(${((v.x + 1) * W) / 2}px,${((1 - v.y) * H) / 2}px) translate(-50%,-50%)`; };

  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden) { last = now; return; }
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016), [s, p] = read(); last = now; born ||= now;
    const home = rails[Math.round(s)]; if (stage.parentElement !== home) { home.append(stage); cur.s = s; cur.p = p; dirty = true; }
    const follow = still ? 1 : 1 - Math.exp(-dt * (names[Math.round(cur.s)] === 'gates' ? 6 : 10)), ds = s - cur.s, i0 = Math.round(cur.s);
    if (Math.abs(ds) > 1.6) cur.s = s - Math.sign(ds) * 1.2; // a jump by link does not replay every chapter
    if (Math.abs(ds) + Math.abs(p - cur.p) > 0.0004) dirty = true;
    cur.s += (s - cur.s) * follow; cur.p = Math.round(cur.s) !== i0 || Math.abs(s - cur.s) > 0.45 ? p : cur.p + (p - cur.p) * follow;
    const idx = clamp(Math.floor(cur.s + 1e-4), 0, names.length - 1), k = still ? Math.round(cur.s - idx) : ease(clamp(cur.s - idx)), from = poses[names[idx]], to = poses[names[Math.min(idx + 1, names.length - 1)]];
    const now_ = names[clamp(Math.round(cur.s), 0, names.length - 1)], part = Math.round(cur.s) > s + 0.01 ? 0 : cur.p;
    // Until a visitor takes the pointer, it opens the first file by itself.
    if (now_ === 'hero' && !desk.own) { const t = still ? 1 : span((now - born) / 1000, 0.9, 2.4), x = lerp(0.62, 0.17, t), y = lerp(0.7, 0.265, t); if (x !== desk.x) { desk.x = x; desk.y = y; dirty = true; } if (now - born > 2700 || still) desk.want = 1; }
    if (now_ === 'pc' && !desk.own) { const a = span(part, 0.05, 0.3), b = span(part, 0.45, 0.8); desk.x = lerp(lerp(0.75, 0.17, a), 0.68, b); desk.y = lerp(lerp(0.78, 0.265, a), 0.46, b); desk.want = part > 0.36 ? 1 : 0; }
    if (Math.abs(desk.want - desk.open) > 0.002) { desk.open = still ? desk.want : lerp(desk.open, desk.want, 1 - Math.exp(-dt * 14)); dirty = true; } else desk.open = desk.want;
    if (Math.abs(tilt.tx - tilt.x) + Math.abs(tilt.ty - tilt.y) > 0.0003) { tilt.x += (tilt.tx - tilt.x) * follow * 0.6; tilt.y += (tilt.ty - tilt.y) * follow * 0.6; dirty = true; }
    const pathK = clamp(1 - Math.abs(cur.s - names.indexOf('path')) * 2.2);
    const near = (n) => clamp(1 - Math.abs(cur.s - names.indexOf(n)) * 2.2), dataK = near('data'), gateK = near('gates'), attackK = near('attack'), endK = clamp(1 - Math.abs(cur.s - names.indexOf('end')) * 2.2);
    const gp = road(now_ === 'gates' ? part : names.indexOf('gates') < cur.s ? 1 : 0);
    if (Math.abs(gp - gateAt) > 0.0005) {
      gateAt = gp; const q = clamp(gp, 0, 4);
      gateItems.forEach((li, n) => { const d = n - q, o = clamp((0.5 - Math.abs(d)) / 0.12); li.style.opacity = o; li.style.visibility = o > 0.01 ? 'visible' : 'hidden'; li.style.transform = still ? 'none' : `translateY(${(d * 56).toFixed(1)}px)`; });
    }
    if (now_ === 'attack' && !attack && Math.abs(cur.s - s) < 0.05) document.querySelector('[data-kind]').click();
    const homeRect = home.getBoundingClientRect(), was = seen; seen = homeRect.top < H && homeRect.bottom > 0; if (seen && !was) dirty = true;
    if (!seen) return;
    if ((pathK > 0 || dataK > 0 || (gateK > 0 && part > 0.78) || (attackK > 0 && now - hitAt < 4200)) && !still) dirty = true;
    if (!dirty) return;
    dirty = false;

    const stand = (n, o) => {
      if (n !== 'gates') { const q = poses[n][o], short = H < 700, drop = narrow ? (short ? { attack: 0.62, data: 0.3, end: 0.98 } : { hero: 0.16, data: 0.18, end: 0.42 })[n] : 0; return drop ? { ...q, y: q.y - drop, s: q.s * (!short ? { hero: 0.92, end: 0.85 }[n] || 1 : n === 'attack' ? 0.82 : n === 'end' ? 0.74 : 0.9) } : q; }
      if (o === 'p' && cur.s > names.indexOf('gates') + 0.01) return { ...poses.attack.p, s: 0.001 }; // its part is over, so it does not cross the text on the way out
      const c = narrow ? [0.12, -1.55, -0.6] : [1.75, -0.15, 0.3], d = (o === 'l' ? 5.5 : -1.25) - road(n === now_ ? part : cur.s > names.indexOf('gates') ? 1 : 0), z = narrow ? 0.95 : 1;
      return P(c[0] + ROAD.x * d * STEP * z, c[1] - (o === 'l' ? 1.05 * z : 0), c[2] + ROAD.z * d * STEP * z, 0, o === 'l' ? -0.5 : 0.5, 0, o === 'l' ? 0.95 * z : Math.max(0.001, z * clamp((d + 1.4) * 5)));
    };
    const l = between(stand(names[idx], 'l'), stand(names[Math.min(idx + 1, names.length - 1)], 'l'), k), f = between(stand(names[idx], 'p'), stand(names[Math.min(idx + 1, names.length - 1)], 'p'), k);
    put(laptop, l, tilt.x, tilt.y); put(phone, f, tilt.x * 1.6, tilt.y * 1.6);
    ['a', 'b'].forEach((n, i) => { const o = phones[i + 1], home = away(i ? 3 : 1.2), q = between(from[n] || home, to[n] || home, k); put(o, q, tilt.x * 1.6, tilt.y * 1.6); o.visible = !!((from[n] && k < 0.98) || (to[n] && k > 0.02)); });
    cam.position.set(0, 0.35, 8.2); cam.lookAt(0, -0.05, 0); cam.updateMatrixWorld(); scene.updateMatrixWorld();

    // the message flies from the laptop to the phone
    const out = now_ === 'copy' ? span(part, 0.52, 0.72) : now_ === 'paste' ? 1 - span(part, 0.5, 0.6) : 0, fly = cur.s >= names.indexOf('copy') ? span(cur.s - names.indexOf('copy'), 0.35, 1) : 0;
    card.visible = out > 0.01;
    if (card.visible) {
      write('DeskBridge', 'ID: 620 743 519', 'Password: 7heaxqa3');
      A.set(-0.75, 0.8, 0.5).applyMatrix4(lid.matrixWorld); B.set(0, 0.3, 0.45).applyMatrix4(phone.matrixWorld);
      card.position.lerpVectors(A, B, fly); card.position.y += Math.sin(fly * Math.PI) * 0.5; card.rotation.set(0, lerp(laptop.rotation.y, phone.rotation.y, fly), 0.05 - 0.09 * fly); card.scale.setScalar(out * (narrow ? 0.75 : 0.85));
    }

    laptop.visible = phone.visible = !(now_ === 'end');
    // the five gates
    const prog = gp, G = narrow ? [0.12, -1.55, -0.6, 0.95] : [1.75, -0.15, 0.3, 1];
    gates.forEach((g, i) => {
      const d = i - prog, a = gateK * clamp(1 + (d + 1) * 4) * clamp(5 - d); g.visible = a > 0.01; if (!g.visible) return;
      g.position.set(G[0] + ROAD.x * d * STEP * G[3], G[1], G[2] + ROAD.z * d * STEP * G[3]); g.rotation.set(0, Math.atan2(ROAD.x, ROAD.z) + Math.PI + tilt.x * 2, 0); g.scale.setScalar(a * G[3] * (1 + 0.09 * Math.max(0, 1 - Math.abs(d) * 4)));
      g.material.color.lerpColors(dim, lit, clamp(0.5 - d * 2.5));
    });
    if (gateK > 0.01) { card.visible = true; const q = Math.round(clamp(prog, 0, 4)), off = clamp(prog, 0, 4) - q, turnOver = still ? 0 : Math.sign(off) * ease(clamp((Math.abs(off) - 0.2) / 0.3)) * 2.05 * (off > 0 ? 1 : 0.53); write(...[['Pixel phone', 'asks to connect', 'to 620 743 519'], ['Pixel phone', 'Proof:', '9f3a 71c0 e25d'], ['Pixel phone', 'Proof and keys:', 'they match'], ['Allow', 'Pixel phone', 'to connect?'], ['Connected', 'Encrypted from', 'end to end']][q]); card.position.set(G[0] - ROAD.x * 0.42 * G[3] + 0.12, G[1], G[2] - ROAD.z * 0.42 * G[3]); card.rotation.set(0, -0.5 + tilt.x * 2 + turnOver, 0.03); card.scale.setScalar(gateK * 0.86 * G[3]); }

    // an attack flies in, meets the shield and falls away
    const since = (now - hitAt) / 1000; shots.visible = dome.visible = false; let flash = 0;
    if (attackK > 0.01 && attack && since < 4.2) {
      const [n, gap, words] = attack, z = l.s, cx = l.x, cy = l.y + 0.75 * z, cz = l.z + 0.7 * z, R = 1.8 * z, fly1 = 0.6; shots.visible = true;
      for (let i = 0; i < SHOTS; i++) {
        const t = since - i * gap, w1 = Math.sin(i * 12.9898) * 0.5, w2 = Math.sin(i * 78.233) * 0.5; let a = i < n && t > 0 ? 1 : 0;
        const dir = v.set((narrow ? 0.15 : -0.5) + w1 * 1.3, 0.55 + w2 * 0.7, 0.85).normalize(), at = t < fly1 ? lerp(6, R, t / fly1) : R;
        A.set(cx + dir.x * at, cy + dir.y * at, cz + dir.z * at);
        if (t >= fly1) { const q = t - fly1; A.x += dir.x * 1.7 * q; A.z += dir.z * 0.6 * q; A.y += 1.3 * q - 4.6 * q * q; a *= clamp(1.5 - q); flash = Math.max(flash, 1 - q * 3.2); }
        if (words) { if (i === 0) { card.visible = a > 0.01; write(...words); card.position.copy(A); card.rotation.set(0.1 + Math.max(0, t - fly1) * 2.2, -0.2, Math.max(0, t - fly1) * -1.6); card.scale.setScalar(Math.max(0.001, a * (narrow ? 0.62 : 0.8))); } a = 0; }
        spot.position.copy(A); spot.rotation.set(t * 5 + i, t * 4, i); spot.scale.setScalar(a * z * (attack[3] || 1)); spot.updateMatrix(); shots.setMatrixAt(i, spot.matrix);
      }
      shots.instanceMatrix.needsUpdate = true; dome.visible = flash > 0.01; dome.position.set(cx, cy, cz); dome.scale.setScalar(R * (1.02 - flash * 0.03)); dome.material.opacity = 0.34 * Math.max(0, flash);
      if (since < 0.1) card.visible = card.visible && !!words;
    }

    // where data goes. In the first walk that is always straight across; in the second the visitor picks.
    const flow = Math.max(pathK, dataK), second = dataK > 0, way = second ? route : 'direct';
    relay.visible = flow > 0.01 || endK > 0.01; bits.visible = flow > 0.01; dots.visible = flow > 0.01; google.visible = dataK > 0.01;
    for (const n in labels) labels[n].style.opacity = 0;
    if (relay.visible) {
      const end = endK > 0.01, r = end ? stand('end', 'r') : second ? stand('data', 'r') : poses.path.r, gapNow = end ? (1 - (still ? 1 : span(part, 0, 0.55))) * (narrow ? 0.8 : 0.45) : 0, liftNow = narrow ? 0 : gapNow * 0.25;
      put(relay, r, tilt.x * 2, tilt.y * 2); relay.scale.setScalar(r.s * (end ? 1 : flow));
      backPlate.position.set(-0.13 - gapNow, 0.13 + liftNow, -0.1); whitePlate.position.set(0.13 + gapNow, -0.13 - liftNow, 0.1); orangePlate.position.set(0.13 + gapNow, -0.13 - liftNow, 0.19);
      C.set(r.x, r.y - 0.2 * r.s, r.z);
    }
    if (bits.visible) {
      tint(!second);
      const r = second ? stand('data', 'r') : poses.path.r, t = still ? 3 : now / 1000, mid = narrow ? 0.45 : 0.3, E = google.position.set(narrow ? 0.85 : 2.9, r.y + 0.02, r.z); google.scale.setScalar(dataK * (narrow ? 0.62 : 0.95));
      A.set(narrow ? 0.9 : 1.35, 1.1, 0.2).applyMatrix4(lid.matrixWorld); B.set(0, 0.7, 0.12).applyMatrix4(phone.matrixWorld);
      const few = { direct: 1, proof: 9, id: 6, relay: 5, ip: 3, stay: 2 }[way];
      for (let i = 0; i < COUNT; i++) {
        const back = i % 3 === 0 && way === 'direct', q = (i / COUNT + t * 0.16) % 1, u = back ? 1 - q : q, w = Math.sin(u * Math.PI); let a = i % few ? 0 : 1;
        if (way === 'direct' || (way === 'ip' && i % 9 === 0)) { spot.position.lerpVectors(A, B, u); spot.position.y += w * mid + (back ? -0.16 : 0.06) * w + Math.sin(i * 12.9) * 0.07 * w; spot.position.z += Math.sin(i * 78.2) * 0.12 * w; }
        else if (way === 'stay') { const o = i * 0.7 + t * 0.9; spot.position.set(0, 1.05, 0.55).applyMatrix4(lid.matrixWorld); spot.position.x += Math.cos(o) * 0.75 * l.s; spot.position.z += Math.sin(o) * 0.4 * l.s; spot.position.y += Math.sin(o * 2) * 0.12; }
        else if (way === 'id') spot.position.lerpVectors(A, C, u);
        else if (way === 'ip') spot.position.lerpVectors(A, i % 2 ? E : C, u);
        else spot.position.lerpVectors(u < 0.5 ? A : C, u < 0.5 ? C : B, (u * 2) % 1);
        const big = way === 'direct' ? 1 : 1.35;
        spot.rotation.set(t + i, t * 0.7 + i, 0); spot.scale.setScalar(a * flow * big * (0.55 + 0.45 * w) * (narrow ? 0.7 : 1)); spot.updateMatrix(); bits.setMatrixAt(i, spot.matrix);
      }
      for (let i = 0; i < DOTS; i++) { const half = DOTS / 2, side = i < half, u = ((i % half) + 0.5) / half, blink = still || second ? 1 : 1 + 1.6 * Math.max(0, 1 - Math.abs(((t * 0.35 + (side ? 0 : 0.5)) % 1) - u) * 9); spot.position.lerpVectors(side ? A : B, C, u); spot.rotation.set(0, 0, 0); spot.scale.setScalar(flow * blink); spot.updateMatrix(); dots.setMatrixAt(i, spot.matrix); }
      bits.instanceMatrix.needsUpdate = dots.instanceMatrix.needsUpdate = true;
      const a = flow > 0.85 ? (flow - 0.85) / 0.15 : 0;
      if (second) { label('ours', r.x, r.y + (narrow ? 0.38 : 0.55), r.z, a); label('google', E.x, r.y + (narrow ? 0.4 : 0.55), r.z, a); }
      else { label('relay', r.x, r.y + (narrow ? 0.5 : 0.62), r.z, a); label('direct', narrow ? 0.1 : f.x, f.y - (narrow ? 0.62 : 0.68), f.z, a); }
    }

    const sig = [now_, ['hero', 'pc', 'path', 'data', 'gates'].includes(now_) ? [desk.x, desk.y, desk.open] : now_ === 'people' ? 0 : part.toFixed(3), Object.keys(tex).length].join();
    if (sig !== shown) { shown = sig; draw(now_, part); }
    gl.render(scene, cam);
    // A slow graphics chip gets fewer pixels instead of fewer frames.
    if (dt > 0.028) slow++; if (++frames === 40) { if (slow > 22 && ratio > 0.8) { ratio = Math.max(0.75, ratio * 0.75); size(); } frames = slow = 0; }
  }

  size();
  loadFirst().then(() => { draw('hero', 0); return gl.compileAsync(scene, cam); }).then(() => {
    document.documentElement.classList.add('ready'); requestAnimationFrame(frame);
    loadRest();
    document.fonts.load('700 50px Bricolage').then(() => document.fonts.load('400 50px Bricolage')).then(() => { written = ''; dirty = true; });
  });
}
