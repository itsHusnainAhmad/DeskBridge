const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const WebSocket = require('ws');
const Auth = require('../shared/auth');
const { createGate } = require('../src/gate');
const { createSignalServer } = require('../src/signal');
const { connectRelay } = require('../src/relay-client');
const { toAbsolute } = require('../src/input');

const sdp = (fp) => `v=0\r\na=fingerprint:sha-256 ${fp}\r\n`;
const tick = () => new Promise((r) => setTimeout(r, 20));

test('sha256, hmac and derive match Node crypto', () => {
  for (const n of [0, 1, 55, 56, 63, 64, 65, 200]) {
    const b = crypto.randomBytes(n);
    assert.equal(Auth.toHex(Auth.sha256(b)), crypto.createHash('sha256').update(b).digest('hex'));
    assert.equal(Auth.toHex(Auth.hmac(b, b)), crypto.createHmac('sha256', b).update(b).digest('hex'));
  }
  assert.equal(Auth.derive('pä55', '123456789', 500), crypto.pbkdf2Sync('pä55', '123456789', 500, 32, 'sha256').toString('hex'));
});

test('swapping a fingerprint breaks the proof', () => {
  const k = Auth.derive('x', 's', 10);
  assert.notEqual(Auth.viewerProof(k, 'n', sdp('AA')), Auth.viewerProof(k, 'n', sdp('BB')));
  assert.notEqual(Auth.viewerProof(k, 'n', sdp('AA')), Auth.viewerProof(k, 'n', sdp('AA') + sdp('BB')));
});

function setup({ accept = true } = {}) {
  const session = Auth.derive('good', 's', 10), unattended = Auth.derive('always', 's', 10);
  const log = { asked: 0, answered: 0 };
  let t = 0;
  const gate = createGate({
    salt: 's', keys: () => ({ session, unattended }), now: () => t,
    ask: async () => { log.asked++; return accept; },
    answer: async () => { log.answered++; return sdp('HOST'); },
  });
  const attempt = async (password, peer = 'p') => {
    const sent = [];
    const ch = { peer, send: (m) => sent.push(m), close() {} };
    gate(ch);
    const { nonce } = sent[0];
    ch.onmessage({ t: 'offer', sdp: sdp('V'), proof: Auth.viewerProof(Auth.derive(password, 's', 10), nonce, sdp('V')) });
    await tick();
    return { last: sent.at(-1), nonce };
  };
  return { attempt, log, session, advance: (ms) => { t += ms; } };
}

test('right password asks, then answers with a valid host proof', async () => {
  const s = setup();
  const { last, nonce } = await s.attempt('good');
  assert.equal(last.t, 'answer');
  assert.equal(last.proof, Auth.hostProof(s.session, nonce, sdp('V'), sdp('HOST')));
  assert.equal(s.log.asked, 1);
});
test('wrong password never prompts or shares', async () => {
  const s = setup();
  assert.equal((await s.attempt('bad')).last.error, 'Wrong password');
  assert.deepEqual(s.log, { asked: 0, answered: 0 });
});
test('declining shares nothing', async () => {
  const s = setup({ accept: false });
  assert.equal((await s.attempt('good')).last.t, 'error');
  assert.equal(s.log.answered, 0);
});
test('unattended password skips the prompt', async () => {
  const s = setup();
  assert.equal((await s.attempt('always')).last.t, 'answer');
  assert.equal(s.log.asked, 0);
});
test('five wrong tries lock out that peer for a minute', async () => {
  const s = setup();
  for (let i = 0; i < 5; i++) await s.attempt('bad');
  assert.match((await s.attempt('good')).last.error, /Too many/);
  assert.equal((await s.attempt('good', 'other')).last.t, 'answer');
  s.advance(61000);
  assert.equal((await s.attempt('good')).last.t, 'answer');
});

test('relay connects a viewer to a host and protects its ID', async () => {
  const server = createSignalServer({ relay: true });
  await new Promise((r) => server.listen(0, r));
  const base = `ws://127.0.0.1:${server.address().port}`;
  let online;
  const ready = new Promise((r) => { online = r; });
  const client = connectRelay({
    url: base, id: '123456789', token: 'a'.repeat(32),
    onStatus: (s) => s === 'online' && online(),
    onSession: (ch) => { ch.onmessage = (m) => ch.send({ echo: m.hi }); },
  });
  await ready;
  const v = new WebSocket(base + '/ws?id=123456789');
  v.on('open', () => v.send(JSON.stringify({ hi: 7 })));
  const got = await new Promise((r) => v.once('message', (d) => r(JSON.parse(d))));
  assert.deepEqual(got, { echo: 7 });
  const thief = new WebSocket(base + '/host');
  thief.on('open', () => thief.send(JSON.stringify({ t: 'register', id: '123456789', token: 'b'.repeat(32) })));
  assert.equal((await new Promise((r) => thief.once('message', (d) => r(JSON.parse(d))))).t, 'error');
  client.stop();
  server.stop();
});

test('mouse maps onto the right monitor, including one left of the main screen', () => {
  const desk = { x: -1000, y: 0, width: 3000, height: 1000 };
  assert.deepEqual(toAbsolute(0, 0, { x: -1000, y: 0, width: 1000, height: 1000 }, desk), [0, 0]);
  assert.deepEqual(toAbsolute(1, 1, { x: 0, y: 0, width: 2000, height: 1000 }, desk), [65535, 65535]);
  assert.deepEqual(toAbsolute(5, -5, { x: 0, y: 0, width: 2000, height: 1000 }, desk), [65535, 0]);
});

test('one pasted text gives both the ID and the password', () => {
  const Invite = require('../shared/invite');
  const want = { id: '323074761', password: 'u28me287' };
  assert.deepEqual(Invite.parse(Invite.make(want.id, want.password)), want);
  assert.deepEqual(Invite.parse(`[10:41 pm, 30/12/2026] Husnain: ${Invite.make(want.id, want.password)}`), want);
  assert.deepEqual(Invite.parse('323 074 761\nu28me287'), want);
  for (const no of ['323074761', 'u28me287', 'my number is 03001234567', '']) assert.equal(Invite.parse(no), null);
});
