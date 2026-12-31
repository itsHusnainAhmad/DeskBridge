// Attacks our own app the way a stranger, a website or a dishonest relay would.
// Usage: node test/security.js <scratch folder>   (APP=<exe> for the packaged app)
const net = require('net'), dgram = require('dgram'), crypto = require('crypto'), fs = require('fs'), os = require('os'), path = require('path');
const WebSocket = require('ws');
const Auth = require('../shared/auth');
const { launch, page, until, sleep, ok, finish } = require('./harness');
const PORT = 47810, URL_ = `ws://127.0.0.1:${PORT}/ws`;
const FP = 'v=0\r\na=fingerprint:sha-256 ' + 'AA:'.repeat(31) + 'AA\r\n';

// A bare client: collects every message, resolves when `stop` matches or the socket closes.
function dial(url, { opts, onMessage, ms = 6000 } = {}) {
  return new Promise((resolve) => {
    const got = [], ws = new WebSocket(url, opts);
    const done = () => { clearTimeout(t); resolve({ got, ws, last: got[got.length - 1] }); };
    const t = setTimeout(() => { ws.terminate(); done(); }, ms);
    ws.on('message', (d) => { const m = JSON.parse(d); got.push(m); if (onMessage?.(m, ws) === 'stop') done(); });
    ws.on('close', done); ws.on('error', done); ws.on('unexpected-response', () => { ws.terminate(); done(); });
  });
}
const offer = (make) => (m, ws) => { if (m.t === 'challenge') ws.send(JSON.stringify({ t: 'offer', sdp: FP, name: 'x', ...make(m) })); };

finish((async () => {
  launch('host', PORT, 9331);
  const host = await page(9331, 'app.html');
  const st = await until('state', () => host.run('state'));
  const key = Auth.derive(st.password, st.id);
  const alive = async () => { try { return (await host.run('1')) === 1 && (await dial(URL_, { onMessage: (m, ws) => { ws.terminate(); return 'stop'; } })).last?.t === 'challenge'; } catch { return false; } };

  /* a website open in the browser on this computer */
  const site = await dial(URL_, { opts: { origin: 'https://evil.example' }, onMessage: (m, ws) => { ws.terminate(); return 'stop'; } });
  ok('websites cannot talk to the app', !site.got.length, site.got.length ? 'the app answered a website' : '');

  /* getting in without permission */
  let sessions = () => host.run('state.sessions.length');
  const none = await dial(URL_, { onMessage: offer(() => ({})) });
  ok('no proof is refused', none.last?.error === 'Wrong password' && !(await sessions()));
  let old;
  const right = await dial(URL_, { ms: 1500, onMessage: (m, ws) => {
    if (m.t === 'challenge') { old = Auth.viewerProof(key, m.nonce, FP); ws.send(JSON.stringify({ t: 'offer', sdp: FP, proof: old, name: '<img src=x onerror="window.hacked=1">' })); }
    if (m.t === 'waiting') for (const t of ['answer', 'ready', 'allow', 'ask:reply']) ws.send(JSON.stringify({ t, yes: true }));
  } });
  ok('even the right password waits for Allow', right.last?.t === 'waiting' && !(await sessions()));
  ok('a name with code in it stays text', !(await host.run('window.hacked')) && (await host.run(`$('askName').textContent.includes('<img')`)));
  await host.run(`$('deny').click()`);
  const replay = await dial(URL_, { onMessage: offer(() => ({ proof: old })) });
  ok('a recorded login cannot be replayed', replay.last?.error === 'Wrong password');
  const swapped = await dial(URL_, { onMessage: offer((m) => ({ sdp: FP.replace(/AA/g, 'BB'), proof: Auth.viewerProof(key, m.nonce, FP) })) });
  ok('a relay cannot swap the encryption key', swapped.last?.error === 'Wrong password');

  /* the same swap, hidden in spellings that our check might miss but the video engine might accept */
  const missed = await host.run(`(async()=>{const a=new RTCPeerConnection();a.createDataChannel('x');await a.setLocalDescription();const sdp=a.localDescription.sdp,line=sdp.match(/a=fingerprint:.*/)[0],evil='BB:'.repeat(31)+'BB';
    const ours=(s)=>[...s.matchAll(/^a=fingerprint:(\\S+) (\\S+)/gim)].some(m=>m[2]===evil),out=[];
    const forms=['a=fingerprint:sha-256\\t'+evil,'a=fingerprint:sha-256  '+evil,'a=fingerprint: sha-256 '+evil,' a=fingerprint:sha-256 '+evil,'a =fingerprint:sha-256 '+evil,'a=fingerprint :sha-256 '+evil,'a=Fingerprint:sha-256 '+evil,'a=fingerprint:sha-256 '+evil+' x','a=fingerprint:sha-256 '+evil+'\\0'];
    for(const f of forms){const s=sdp.replace(line,line+'\\r\\n'+f);if(ours(s))continue;const b=new RTCPeerConnection();try{await b.setRemoteDescription({type:'offer',sdp:s});if(b.remoteDescription.sdp.includes(evil)||b.pendingRemoteDescription?.sdp.includes(evil))out.push(JSON.stringify(f.slice(0,24)))}catch{}b.close()}a.close();return out})()`);
  ok('no hidden spelling of the key slips past the check', !missed.length, missed.join(' '));

  /* guessing, many at once: four of the five allowed mistakes at most were used above */
  const tries = await Promise.all(Array.from({ length: 40 }, () => dial(URL_, { onMessage: offer(() => ({ proof: crypto.randomBytes(32).toString('hex') })) })));
  const wrong = tries.filter((r) => r.last?.error === 'Wrong password').length;
  ok('guessing is stopped', wrong <= 5 && tries.some((r) => /Too many/.test(r.last?.error)), `${wrong} of 40 guesses were checked`);
  const locked = await dial(URL_, { onMessage: offer((m) => ({ proof: Auth.viewerProof(key, m.nonce, FP) })) });
  ok('the lock also holds for a right guess', /Too many/.test(locked.last?.error));

  /* junk that could crash it */
  for (const junk of ['null', '[]', '1', '{', '{"t":"offer","sdp":null}', '{"t":"offer","sdp":{"a":1},"proof":["x"]}', '{"t":"offer","name":{"toString":1}}', 'x'.repeat(300 * 1024)]) await dial(URL_, { ms: 700, onMessage: (m, ws) => ws.send(junk) });
  const udp = dgram.createSocket('udp4');
  for (const junk of ['null', '{', '{"app":"deskbridge"}', 'x'.repeat(5000)]) udp.send(junk, 47801, '127.0.0.1');
  await sleep(300); udp.close();
  ok('survives junk messages', await alive());
  const flood = Array.from({ length: 400 }, () => { const w = new WebSocket(URL_); w.on('error', () => {}); return w; });
  await sleep(2500);
  const open = flood.filter((w) => w.readyState === 1).length;
  ok('a flood of idle connections is limited', open <= 64, `${open} of 400 stayed open`);
  flood.forEach((w) => w.terminate());
  await sleep(500);
  ok('works again after the flood', await alive());
  const raw = (target) => new Promise((r) => { const s = net.connect(PORT, '127.0.0.1', () => s.write(`GET ${target} HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${crypto.randomBytes(16).toString('base64')}\r\n\r\n`)); s.on('error', r); s.on('close', r); setTimeout(() => { s.destroy(); r(); }, 600); });
  for (const t of ['//', 'http://', '/%', '/ws?id=%ff', '//:0']) await raw(t);
  // An uncaught error leaves Electron showing an error window, which blocks everything else.
  ok('survives a broken address', await alive());

  /* an allowed person going further than allowed */
  launch('viewer', 47820, 9332);
  const vm = await page(9332, 'app.html');
  await until('viewer ready', () => vm.run('!!state'));
  await until('lock over', async () => !/Too many/.test((await dial(URL_, { onMessage: offer(() => ({ proof: 'x' })) })).last?.error), 75000);
  await vm.run(`$('target').value='127.0.0.1:${PORT}';$('targetPw').value='${st.password}';$('connect').requestSubmit()`);
  const v = await page(9332, 'viewer.html');
  await until('prompt', () => host.run(`$('ask').open`));
  await host.run(`$('allow').click()`);
  await until('connected', () => v.run('live&&perms.files'));
  const calls = ['state', 'password:new', 'password:unattended', 'ask:reply', 'perm', 'relay', 'session:end', 'capture', 'host:reply'];
  const refused = await v.run(`Promise.all(${JSON.stringify(calls)}.map(c=>api.call(c,{}).then(()=>c,()=>null))).then(r=>r.filter(Boolean))`);
  ok('the remote screen page has no owner powers', !refused.length, refused.join(' '));
  ok('pages cannot reach Node or the disk', (await v.run('typeof require+typeof process')) === 'undefinedundefined' && (await host.run('typeof require+typeof process')) === 'undefinedundefined');
  const name = `deskbridge-security-${Date.now()}.bin`, saved = path.join(os.homedir(), 'Downloads', 'DeskBridge', name);
  await v.run(`void files.send([new File([new Uint8Array(4e8)],${JSON.stringify(name)})])`);
  await until('transfer started', () => fs.existsSync(saved) && fs.statSync(saved).size > 0);
  await host.run(`api.call('perm',{sid:state.sessions[0].sid,name:'files',on:false})`);
  await sleep(1500);
  const size = () => { try { return fs.statSync(saved).size; } catch { return 0; } };
  const a = size(); await sleep(1500); const b = size();
  ok('turning files off stops a running transfer', a === b, `${a} then ${b} bytes`);
  await host.run(`api.call('session:end',state.sessions[0].sid)`);
  await sleep(1500);
  try { fs.unlinkSync(saved); } catch {}

  /* our own relay, with throwaway IDs */
  if (st.relayUrl) {
    const id = String(crypto.randomInt(100000000, 1000000000)), reg = (token) => (ws) => ws.send(JSON.stringify({ t: 'register', id, token }));
    const claim = (token, ms) => new Promise((r) => { const ws = new WebSocket(new URL('/host?id=' + id, st.relayUrl)); ws.on('open', () => reg(token)(ws)); ws.on('message', (d) => r({ ws, m: JSON.parse(d) })); ws.on('error', () => r({ ws, m: {} })); setTimeout(() => r({ ws, m: {} }), ms || 10000); });
    const mine = await claim('a'.repeat(48)), thief = await claim('b'.repeat(48));
    ok('nobody can take over an ID on the relay', mine.m.t === 'registered' && thief.m.t === 'error', `${mine.m.t}, then ${thief.m.t}`);
    mine.ws.terminate(); thief.ws.terminate();
  }
})());
