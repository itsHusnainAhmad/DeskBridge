// Keeps this computer registered with the relay and turns relayed viewers
// into the same channel objects the LAN server produces.
const WebSocket = require('ws');

function connectRelay({ url, id, token, onSession, onStatus }) {
  let ws, timer, beat, stopped = false, delay = 1000;
  const channels = new Map();
  const open = () => {
    onStatus('connecting');
    try { ws = new WebSocket(new URL('/host?id=' + id, url)); } catch { return onStatus('error'); }
    const me = ws;
    let alive = true;
    ws.on('open', () => {
      ws.send(JSON.stringify({ t: 'register', id, token }));
      // Notices a dead connection, for example after the PC wakes from sleep.
      beat = setInterval(() => { if (!alive) return me.terminate(); alive = false; me.ping(); }, 30000);
    });
    ws.on('pong', () => { alive = true; });
    ws.on('message', (data) => {
      let m;
      try { m = JSON.parse(data); } catch { return; }
      if (!m || typeof m !== 'object') return;
      if (m.t === 'registered') { delay = 1000; onStatus('online'); }
      if (m.t === 'error') { stopped = true; onStatus('error'); }
      if (m.t === 'open') {
        const { sid } = m;
        const say = (x) => { if (ws.readyState === 1) ws.send(JSON.stringify(x)); };
        const ch = { peer: 'relay', send: (d) => say({ t: 'msg', sid, d }), close: () => say({ t: 'close', sid }) };
        if (channels.size >= 32) return ch.close();
        channels.set(sid, ch);
        onSession(ch);
      }
      if (m.t === 'msg' && m.d) channels.get(m.sid)?.onmessage?.(m.d);
      if (m.t === 'close') { channels.get(m.sid)?.onclose?.(); channels.delete(m.sid); }
    });
    ws.on('error', () => {});
    ws.on('close', () => {
      clearInterval(beat);
      for (const ch of channels.values()) ch.onclose?.();
      channels.clear();
      if (stopped) return;
      onStatus('offline');
      timer = setTimeout(open, delay);
      delay = Math.min(delay * 2, 30000);
    });
  };
  open();
  return { stop() { stopped = true; clearTimeout(timer); clearInterval(beat); ws?.close(); } };
}
module.exports = { connectRelay };
