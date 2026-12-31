// The internet relay on Cloudflare's free plan. One Durable Object per
// DeskBridge ID; it sleeps between messages, so waiting PCs cost nothing.
// It only introduces two computers. Screen, input and files never pass here.
import { DurableObject } from 'cloudflare:workers';

const MAX = 256 * 1024;
const say = (ws, m) => { try { ws.send(JSON.stringify(m)); } catch {} };
const end = (ws) => { try { ws.close(1000); } catch {} };

export class Room extends DurableObject {
  host() { return this.ctx.getWebSockets('host').find((w) => w.deserializeAttachment()?.ready); }

  async fetch(request) {
    const url = new URL(request.url), role = url.pathname === '/host' ? 'host' : 'viewer';
    const [client, ws] = Object.values(new WebSocketPair());
    const sid = crypto.randomUUID();
    this.ctx.acceptWebSocket(ws, role === 'host' ? ['host'] : ['viewer', sid]);
    ws.serializeAttachment({ role, sid, id: url.searchParams.get('id'), ready: false });
    if (role === 'viewer') {
      const host = this.host();
      if (host) say(host, { t: 'open', sid });
      else { say(ws, { t: 'error', error: 'That computer is offline' }); end(ws); }
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, data) {
    if (typeof data !== 'string' || data.length > MAX) return end(ws);
    let m;
    try { m = JSON.parse(data); } catch { return; }
    if (!m || typeof m !== 'object') return;
    const me = ws.deserializeAttachment();
    if (me.role === 'viewer') {
      const host = this.host();
      if (host) say(host, { t: 'msg', sid: me.sid, d: m });
      return;
    }
    if (me.ready) {
      const [viewer] = typeof m.sid === 'string' ? this.ctx.getWebSockets(m.sid) : [];
      if (!viewer) return;
      if (m.t === 'msg') say(viewer, m.d);
      if (m.t === 'close') end(viewer);
      return;
    }
    const valid = m.t === 'register' && m.id === me.id && typeof m.token === 'string' && m.token.length >= 32 && m.token.length <= 128;
    const owner = valid && (await this.ctx.storage.get('token'));
    if (!valid || (owner && owner !== m.token)) { say(ws, { t: 'error', error: 'This ID is taken or invalid' }); return end(ws); }
    if (!owner) await this.ctx.storage.put('token', m.token);
    const old = this.host();
    if (old) { old.serializeAttachment({ ...old.deserializeAttachment(), ready: false }); this.dropViewers(); end(old); }
    ws.serializeAttachment({ ...me, ready: true });
    say(ws, { t: 'registered' });
  }

  dropViewers() { for (const v of this.ctx.getWebSockets('viewer')) end(v); }
  webSocketClose(ws) {
    const me = ws.deserializeAttachment();
    end(ws);
    if (me.role === 'host') { if (me.ready) this.dropViewers(); return; }
    const host = this.host();
    if (host) say(host, { t: 'close', sid: me.sid });
  }
  webSocketError(ws) { this.webSocketClose(ws); }
}

export default {
  fetch(request, env) {
    const url = new URL(request.url), id = url.searchParams.get('id') || '';
    if (request.headers.get('upgrade') !== 'websocket') return new Response('DeskBridge relay by Husnain Ahmad - https://husnainahmad.vercel.app');
    if (!['/host', '/ws'].includes(url.pathname) || !/^[1-9]\d{8}$/.test(id)) return new Response('Bad request', { status: 400 });
    return env.ROOMS.get(env.ROOMS.idFromName(id)).fetch(request);
  },
};
