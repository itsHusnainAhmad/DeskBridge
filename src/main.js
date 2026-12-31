const { app, BrowserWindow, Menu, Notification, Tray, WebContentsView, clipboard, desktopCapturer, dialog, ipcMain, nativeImage, safeStorage, screen, shell } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');
const Auth = require('../shared/auth');
const { createSignalServer } = require('./signal');
const { connectRelay } = require('./relay-client');
const { createGate } = require('./gate');
const { createReceiver } = require('./files');
const discovery = require('./discovery');

const PORT = Number(process.env.DESKBRIDGE_PORT) || 47800;
const PUBLIC = path.join(__dirname, '../public');
const PRELOAD = path.join(__dirname, 'preload.js');

// Real LAN addresses instead of .local names, which many routers do not resolve.
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns');
app.commandLine.appendSwitch('disable-renderer-backgrounding');

let win, tray, relay, quitting = false, newInput = null;
let config, sessionPassword, sessionKey, unattendedKey = null;
let serverError = null, relayStatus = 'off';
const sessions = new Map(); // sid -> live session on this computer
const asks = new Map(); // sid -> resolve(boolean)
const replies = new Map(); // sid -> { resolve, reject }
const transfers = new Map(); // key -> receiver or file being sent
let captureDisplay = null;

/* ---------- settings ---------- */
const configFile = () => path.join(app.getPath('userData'), 'deskbridge.json');
function loadConfig() {
  try { config = JSON.parse(fs.readFileSync(configFile(), 'utf8')); } catch { config = {}; }
  if (!/^[1-9]\d{8}$/.test(config.id)) config.id = String(crypto.randomInt(100000000, 1000000000));
  config.token ||= crypto.randomBytes(24).toString('hex');
  config.relayUrl ??= require('./defaults.json').relayUrl;
  config.recent ||= [];
  config.perms ||= { control: true, clipboard: true, files: true, audio: true };
  if (config.unattended) {
    try { unattendedKey = safeStorage.decryptString(Buffer.from(config.unattended, 'base64')); } catch { delete config.unattended; }
  }
  saveConfig();
}
function saveConfig() {
  fs.mkdirSync(path.dirname(configFile()), { recursive: true });
  // An untouched relay setting is not stored, so app updates can change the default.
  const { relayUrl, ...rest } = config;
  const custom = relayUrl !== require('./defaults.json').relayUrl;
  fs.writeFileSync(configFile(), JSON.stringify(custom ? config : rest, null, 2));
}
function newPassword() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  sessionPassword = Array.from({ length: 8 }, () => abc[crypto.randomInt(abc.length)]).join('');
  sessionKey = Auth.derive(sessionPassword, config.id);
}

/* ---------- windows ---------- */
const toUi = (channel, data) => { if (win && !win.isDestroyed()) win.webContents.send(channel, data); };
function state() {
  return {
    id: config.id, password: sessionPassword, name: os.hostname(), unattended: !!unattendedKey,
    addresses: discovery.lanAddresses().filter((a) => !a.virtual).map((a) => a.address + (PORT === 47800 ? '' : ':' + PORT)),
    relayUrl: config.relayUrl || '', relayStatus, serverError, recent: config.recent, perms: config.perms,
    viewing: viewer?.label || null, viewerShown: viewer?.shown || false, canControl: !!newInput, displays: displays(),
    sessions: [...sessions.values()].map((s) => ({ sid: s.sid, name: s.name, peer: s.peer, perms: s.perms, unattended: s.unattended })),
  };
}
const refresh = () => {
  toUi('state', state());
  tray?.setToolTip(sessions.size ? `DeskBridge: ${sessions.size} connected to this PC` : 'DeskBridge');
};
function showMain() { win.show(); if (win.isMinimized()) win.restore(); win.focus(); }

function harden(w) {
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (e) => e.preventDefault());
}
const webPreferences = { preload: PRELOAD, sandbox: true, contextIsolation: true, backgroundThrottling: false };

function createMain() {
  win = new BrowserWindow({ width: 900, height: 690, minWidth: 720, minHeight: 560, backgroundColor: '#faf7f4', title: 'DeskBridge', icon: icon(64), webPreferences });
  harden(win);
  win.webContents.session.setDisplayMediaRequestHandler(async (request, done) => {
    const wanted = captureDisplay;
    if (wanted === null) return done({});
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
    const source = sources.find((s) => s.display_id === String(wanted)) || (sources.length === 1 ? sources[0] : null);
    if (!source) return done({});
    done(request.audioRequested ? { video: source, audio: 'loopback' } : { video: source });
  });
  win.loadFile(path.join(PUBLIC, 'app.html'));
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); } // like Home: only Disconnect ends a connection
  });
  for (const e of ['resize', 'enter-full-screen', 'leave-full-screen']) win.on(e, layoutViewer);
}
// The remote screen opens inside the main window, never as a second one.
// It is a separate view because the page below it may be sharing this screen.
let viewer = null; // { view, label, shown, size }
function layoutViewer() {
  if (!viewer) return;
  const [width, height] = win.getContentSize();
  viewer.view.setBounds({ x: 0, y: 0, width, height });
}
function showViewer(on) {
  if (!viewer) return;
  viewer.shown = on;
  viewer.view.setVisible(on);
  layoutViewer();
  (on ? viewer.view : win).webContents.focus();
}
function openViewer(url, label, password) {
  closeViewer();
  const view = new WebContentsView({ webPreferences });
  harden(view);
  view.setBackgroundColor('#1a110c');
  view.webContents.on('before-input-event', () => view.webContents.setIgnoreMenuShortcuts(true));
  viewer = { view, label, password, shown: true, size: null };
  if (!win.isMaximized() && !win.isFullScreen()) {
    const old = win.getBounds(), area = screen.getDisplayMatching(old).workArea;
    const width = Math.min(area.width, Math.max(old.width, 1200)), height = Math.min(area.height, Math.max(old.height, 760));
    if (width !== old.width || height !== old.height) {
      viewer.size = old;
      const fit = (at, size, from, room) => Math.max(from, Math.min(at, from + room - size));
      win.setBounds({ x: fit(old.x, width, area.x, area.width), y: fit(old.y, height, area.y, area.height), width, height });
    }
  }
  win.contentView.addChildView(view);
  view.webContents.loadFile(path.join(PUBLIC, 'viewer.html'), { query: { ws: url, label, me: os.hostname(), muted: process.env.DESKBRIDGE_TEST || '' } });
  showViewer(true);
  refresh();
}
function closeViewer() {
  if (!viewer) return;
  const { view, size } = viewer;
  viewer = null;
  win.contentView.removeChildView(view);
  view.webContents.close();
  if (win.isFullScreen()) win.setFullScreen(false);
  else if (size && !win.isMaximized()) win.setBounds(size);
  win.webContents.focus();
  refresh();
}
// Two overlapping screens, drawn in code so there is no image file to ship.
function icon(size) {
  const b = Buffer.alloc(size * size * 4), u = size / 16;
  const box = (x0, y0, x1, y1, [r, g, bl]) => {
    for (let y = Math.round(y0 * u); y < y1 * u; y++) for (let x = Math.round(x0 * u); x < x1 * u; x++) b.set([bl, g, r, 255], (y * size + x) * 4);
  };
  box(1, 2, 11, 10, [90, 34, 6]); box(5, 6, 15, 14, [243, 245, 241]); box(6, 7, 15, 14, [255, 106, 0]);
  return nativeImage.createFromBitmap(b, { width: size, height: size });
}

/* ---------- people connecting to this computer ---------- */
function displays() {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, i) => ({
    id: d.id, primary: d.id === primary, virtual: /vdd|virtual|idd/i.test(d.label || ''),
    label: d.label || `Screen ${i + 1}`, width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor),
  }));
}
const say = (s, m) => toUi('host:send', { sid: s.sid, m });
const info = (s) => say(s, { t: 'info', name: os.hostname(), displays: displays(), current: s.displayId, perms: s.perms });

function ask({ name, peer }) {
  const sid = crypto.randomUUID();
  return new Promise((resolve) => {
    const covered = viewer?.shown || false; // the question is on the page below the remote screen
    showViewer(false);
    const finish = (yes) => { clearTimeout(timer); asks.delete(sid); toUi('ask:done', sid); if (covered && !asks.size) showViewer(true); resolve(yes); };
    const timer = setTimeout(() => finish(false), 45000);
    asks.set(sid, finish);
    toUi('ask', { sid, name, peer });
    showMain();
    win.flashFrame(true);
  });
}
function answer({ name, peer, sdp, unattended }) {
  const sid = crypto.randomUUID();
  const s = { sid, name, peer, unattended, perms: { ...config.perms }, displayId: screen.getPrimaryDisplay().id, input: newInput?.() };
  sessions.set(sid, s);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Screen capture timed out')), 20000);
    replies.set(sid, { resolve, reject, timer });
    toUi('host:start', { sid, sdp, displayId: s.displayId, audio: s.perms.audio });
  }).then((out) => {
    refresh();
    if (unattended) new Notification({ title: 'DeskBridge', body: `${name} connected to this PC` }).show();
    return out;
  }).catch((e) => { endSession(sid); throw e; });
}
function endSession(sid) {
  const s = sessions.get(sid);
  if (!s) return;
  sessions.delete(sid);
  s.input?.releaseAll();
  toUi('host:stop', { sid });
  refresh();
}

const num = Number.isFinite;
function onControl(s, m) {
  const input = s.perms.control ? s.input : null;
  switch (m?.t) {
    case 'ready': return info(s);
    case 'mv':
    case 'btn': {
      if (!input || !num(m.x) || !num(m.y)) return;
      const d = screen.getAllDisplays().find((x) => x.id === s.displayId);
      if (!d) return;
      input.move(m.x, m.y, screen.dipToScreenRect(null, d.bounds));
      if (m.t === 'btn') input.button(m.b, m.d === true);
      return;
    }
    case 'wh': if (input && num(m.dx) && num(m.dy)) input.wheel(m.dx, m.dy); return;
    case 'key': if (input && typeof m.c === 'string') input.key(m.c, m.d === true); return;
    case 'text': if (input && typeof m.s === 'string') input.text(m.s.slice(0, 1000)); return;
    case 'up': return input?.releaseAll();
    case 'clip':
      if (s.perms.clipboard && typeof m.s === 'string') { lastClip = m.s; clipboard.writeText(m.s); }
      return;
    case 'chat': if (typeof m.s === 'string') toUi('chat', { sid: s.sid, name: s.name, s: m.s.slice(0, 4000) }); return;
    case 'display':
      if (!screen.getAllDisplays().some((d) => d.id === m.id)) return;
      s.input?.releaseAll();
      s.displayId = m.id;
      toUi('host:display', { sid: s.sid, displayId: m.id });
      return info(s);
  }
}

let lastClip = '';
function watchClipboard() {
  lastClip = clipboard.readText();
  setInterval(() => {
    if (!sessions.size) return;
    const now = clipboard.readText();
    if (now === lastClip) return;
    lastClip = now;
    if (now && now.length < 200000) for (const s of sessions.values()) if (s.perms.clipboard) say(s, { t: 'clip', s: now });
  }, 800);
}

/* ---------- requests from our own windows ---------- */
function startRelay() {
  relay?.stop();
  relay = null;
  relayStatus = 'off';
  if (config.relayUrl) {
    relay = connectRelay({ url: config.relayUrl, id: config.id, token: config.token, onSession: gate, onStatus: (s) => { relayStatus = s; refresh(); } });
  }
  refresh();
}
let gate;

async function connect(target, password) {
  const t = String(target).replace(/\s/g, '');
  let url;
  if (/^\d{9}$/.test(t)) {
    if (t === config.id) throw new Error('That is the ID of this computer');
    const found = process.env.DESKBRIDGE_NO_LAN ? null : await discovery.find(t); // the switch is for testing the relay
    if (found) url = `ws://${found.host}:${found.port}/ws`;
    else if (config.relayUrl) url = new URL('/ws?id=' + t, config.relayUrl).href;
    else throw new Error('Not found on this network. Check the ID, or set up a relay to connect over the internet.');
  } else {
    const m = t.match(/^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?$/);
    if (!m) throw new Error('Enter a 9-digit ID or an IP address');
    url = `ws://${m[1]}:${m[2] || 47800}/ws`;
  }
  config.recent = [t, ...config.recent.filter((r) => r !== t)].slice(0, 5);
  saveConfig();
  refresh();
  openViewer(url, t, typeof password === 'string' ? password.slice(0, 200) : '');
}

function handlers() {
  // Privileged calls are limited to the main window; viewers only get file and clipboard access.
  const main = (name, fn) => ipcMain.handle(name, (e, ...a) => {
    if (e.sender !== win.webContents) throw new Error('Not allowed');
    return fn(...a);
  });
  main('state', state);
  main('connect', (c) => connect(c?.target ?? c, c?.password).then(() => null, (e) => e.message));
  main('password:new', () => { newPassword(); refresh(); });
  main('password:unattended', (p) => {
    if (!p) { unattendedKey = null; delete config.unattended; }
    else {
      if (typeof p !== 'string' || p.length < 10) return 'Use at least 10 characters';
      if (!safeStorage.isEncryptionAvailable()) return 'Windows could not encrypt the password';
      unattendedKey = Auth.derive(p, config.id);
      config.unattended = safeStorage.encryptString(unattendedKey).toString('base64');
    }
    saveConfig(); refresh();
    return null;
  });
  main('relay', (u) => {
    if (u) { try { if (!/^wss?:$/.test(new URL(u).protocol)) throw 0; } catch { return 'Use an address that starts with wss://'; } }
    config.relayUrl = u || '';
    saveConfig(); startRelay();
    return null;
  });
  main('perm', ({ sid, name, on }) => {
    const s = sid ? sessions.get(sid) : null;
    const perms = s ? s.perms : config.perms;
    if (!Object.hasOwn(perms, name)) return;
    if (s && name === 'control' && !on) s.input?.releaseAll();
    perms[name] = !!on;
    if (s) { toUi('host:audio', { sid, on: s.perms.audio }); info(s); } else saveConfig();
    refresh();
  });
  main('ask:reply', ({ sid, yes }) => asks.get(sid)?.(yes === true));
  main('session:end', endSession);
  main('site', () => shell.openExternal('https://husnainahmad.vercel.app'));
  main('capture', (id) => { captureDisplay = id; });
  main('host:reply', ({ sid, sdp, error }) => {
    const r = replies.get(sid);
    if (!r) return;
    replies.delete(sid);
    clearTimeout(r.timer);
    if (error) r.reject(new Error(error)); else r.resolve(sdp);
  });
  ipcMain.on('host:ctl', (e, { sid, m }) => {
    const s = e.sender === win.webContents && sessions.get(sid);
    if (s) onControl(s, m);
  });

  const allowed = (e, sid) => e.sender !== win.webContents || sessions.get(sid)?.perms.files;
  ipcMain.handle('file:receive', async (e, { sid, name, size }) => {
    if (!allowed(e, sid)) throw new Error('File transfer is turned off');
    const key = crypto.randomUUID();
    const t = await createReceiver(path.join(app.getPath('downloads'), 'DeskBridge'), name, size);
    transfers.set(key, { ...t, allowed: () => allowed(e, sid) });
    return key;
  });
  ipcMain.handle('file:write', async (e, { key, data }) => {
    const t = transfers.get(key);
    if (!t?.write) throw new Error('Transfer ended');
    try {
      if (!t.allowed()) throw new Error('File transfer is turned off'); // may change while a file is arriving
      await t.write(Buffer.from(data));
    } catch (err) { transfers.delete(key); await t.abort(); throw err; }
  });
  ipcMain.handle('file:finish', async (e, { key, ok }) => {
    const t = transfers.get(key);
    transfers.delete(key);
    if (!t) return null;
    return ok ? path.basename(await t.finish()) : (await t.abort(), null);
  });
  ipcMain.handle('file:folder', () => shell.openPath(path.join(app.getPath('downloads'), 'DeskBridge')));
  ipcMain.handle('clip:read', () => clipboard.readText());
  ipcMain.handle('clip:write', (e, s) => { clipboard.writeText(String(s)); });
  ipcMain.handle('fullscreen', () => win.setFullScreen(!win.isFullScreen()));
  // Handed over once, and never through the page address.
  ipcMain.handle('viewer:password', (e) => {
    if (e.sender !== viewer?.view.webContents) return '';
    const p = viewer.password;
    viewer.password = '';
    return p;
  });
  ipcMain.handle('viewer:close', closeViewer);
  ipcMain.handle('viewer:home', () => showViewer(false));
  main('viewer:show', () => showViewer(true));
}

/* ---------- start ---------- */
function addTray() {
  tray = new Tray(icon(32));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open DeskBridge', click: showMain },
    { label: 'Disconnect everyone', click: () => { for (const sid of [...sessions.keys()]) endSession(sid); } },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]));
  tray.on('click', showMain);
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', showMain);
  app.on('before-quit', () => { quitting = true; for (const sid of [...sessions.keys()]) endSession(sid); });
  app.on('window-all-closed', () => {});
  app.whenReady().then(() => {
    app.setAppUserModelId('app.deskbridge');
    Menu.setApplicationMenu(null);
    loadConfig();
    newPassword();
    if (process.platform === 'win32') newInput = require('./input').createInput();
    handlers();
    createMain();
    if (!process.env.DESKBRIDGE_TEST) addTray(); // test copies stay out of the taskbar corner
    gate = createGate({ salt: config.id, keys: () => ({ session: sessionKey, unattended: unattendedKey }), ask, answer });
    const server = createSignalServer({ onSession: gate });
    server.on('error', (e) => { serverError = e.code === 'EADDRINUSE' ? `Port ${PORT} is used by another program` : e.message; refresh(); });
    server.listen(PORT);
    discovery.answerQueries(config.id, PORT);
    startRelay();
    watchClipboard();
    const changed = () => { for (const s of sessions.values()) info(s); refresh(); };
    screen.on('display-added', changed);
    screen.on('display-removed', changed);
    screen.on('display-metrics-changed', changed);
  });
}
