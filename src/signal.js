// WebSocket signalling. Embedded in the app for LAN use, and also used
// by relay/server.js so two PCs on different networks can find each other.
const http = require('http');
const { WebSocketServer } = require('ws');

const MAX_FRAME = 256 * 1024;
const MAX_OPEN = 64, MAX_PER_PEER = 12; // strangers can only hold a few connections open

function parse(data) {
  try {
    const m = JSON.parse(data);
    return m && typeof m === 'object' ? m : null;
  } catch { return null; }
}
const sendTo = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };

function createSignalServer({ onSession, relay = false }) {
  const hosts = new Map(); // id -> { ws, token, viewers }
  const tokens = new Map(); // id -> token of its first owner
  let nextSid = 1;

  const server = http.createServer((req, res) => res.end('DeskBridge'));

  // Browsers name the website they come from. Our own windows are files and phones send nothing,
  // so a web page must never get to try passwords against this computer.
  const verifyClient = ({ req }) => {
    if (/^https?:/i.test(req.headers.origin || '')) return false;
    if (relay) return true;
    let same = 0;
    for (const c of wss.clients) if (c.peer === req.socket.remoteAddress) same++;
    return wss.clients.size < MAX_OPEN && same < MAX_PER_PEER;
  };
  const wss = new WebSocketServer({ server, maxPayload: MAX_FRAME, verifyClient });
  wss.on('error', () => {}); // reported through the http server
  wss.on('connection', (ws, req) => {
    ws.alive = true;
    ws.peer = req.socket.remoteAddress;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => {});
    let url;
    try { url = new URL(req.url, 'http://x'); } catch { return ws.close(); }
    if (relay && url.pathname === '/host') return acceptHost(ws);
    if (url.pathname !== '/ws') return ws.close();
    if (relay) return bridge(ws, url.searchParams.get('id'));
    const channel = {
      peer: req.socket.remoteAddress,
      send: (m) => sendTo(ws, m),
      close: () => ws.close(),
      onmessage: null,
      onclose: null,
    };
    ws.on('message', (d) => { const m = parse(d); if (m) channel.onmessage?.(m); });
    ws.on('close', () => channel.onclose?.());
    onSession(channel);
  });

  function acceptHost(ws) {
    let me = null;
    ws.on('message', (d) => {
      const m = parse(d);
      if (!m) return;
      if (!me) {
        const valid = m.t === 'register' && /^\d{9}$/.test(m.id) && typeof m.token === 'string' && m.token.length >= 32;
        if (!valid || (tokens.has(m.id) && tokens.get(m.id) !== m.token)) {
          sendTo(ws, { t: 'error', error: 'This ID is taken or invalid' });
          return ws.close();
        }
        hosts.get(m.id)?.ws.close();
        tokens.set(m.id, m.token);
        me = { id: m.id, ws, viewers: new Map() };
        hosts.set(m.id, me);
        return sendTo(ws, { t: 'registered' });
      }
      const viewer = me.viewers.get(m.sid);
      if (!viewer) return;
      if (m.t === 'msg') sendTo(viewer, m.d);
      if (m.t === 'close') viewer.close();
    });
    ws.on('close', () => {
      if (!me) return;
      if (hosts.get(me.id) === me) hosts.delete(me.id);
      for (const v of me.viewers.values()) v.close();
    });
  }

  function bridge(ws, id) {
    const host = hosts.get(id);
    if (!host) { sendTo(ws, { t: 'error', error: 'That computer is offline' }); return ws.close(); }
    const sid = nextSid++;
    host.viewers.set(sid, ws);
    sendTo(host.ws, { t: 'open', sid });
    ws.on('message', (d) => { const m = parse(d); if (m) sendTo(host.ws, { t: 'msg', sid, d: m }); });
    ws.on('close', () => { host.viewers.delete(sid); sendTo(host.ws, { t: 'close', sid }); });
  }

  const beat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) { ws.terminate(); continue; }
      ws.alive = false;
      ws.ping();
    }
  }, 25000);
  server.on('close', () => clearInterval(beat));
  server.stop = () => { for (const ws of wss.clients) ws.terminate(); wss.close(); server.close(); };
  return server;
}

module.exports = { createSignalServer };
