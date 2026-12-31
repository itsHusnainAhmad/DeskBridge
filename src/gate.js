// Decides who gets in: checks the password proof, slows down guessing, then
// asks the person at the computer unless the unattended password was used.
const crypto = require('crypto');
const Auth = require('../shared/auth');

const MAX_FAILS = 5, WINDOW = 60000;

function createGate({ salt, keys, ask, answer, now = Date.now }) {
  const fails = new Map();
  const blocked = (peer) => {
    const recent = (fails.get(peer) || []).filter((t) => now() - t < WINDOW);
    if (recent.length) fails.set(peer, recent); else fails.delete(peer);
    return recent.length >= MAX_FAILS;
  };
  const same = (a, b) => typeof b === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

  return function handle(channel) {
    const nonce = crypto.randomBytes(16).toString('hex');
    let used = false, gone = false;
    const refuse = (error) => { channel.send({ t: 'error', error }); channel.close(); };
    const idle = setTimeout(() => { if (!used) channel.close(); }, 20000);
    channel.onclose = () => { gone = true; clearTimeout(idle); };
    channel.onmessage = async (m) => {
      if (m.t !== 'offer' || used) return;
      used = true;
      clearTimeout(idle);
      if (blocked(channel.peer)) return refuse('Too many wrong passwords. Wait one minute.');
      try {
        const { session, unattended } = keys();
        const ok = (k) => k && same(Auth.viewerProof(k, nonce, m.sdp), m.proof);
        const viaUnattended = ok(unattended);
        const key = viaUnattended ? unattended : ok(session) ? session : null;
        if (!key) {
          fails.set(channel.peer, [...(fails.get(channel.peer) || []), now()]);
          return refuse('Wrong password');
        }
        const name = String(m.name || 'Unknown device').slice(0, 60);
        if (!viaUnattended) {
          channel.send({ t: 'waiting' });
          if (!(await ask({ name, peer: channel.peer }))) return refuse('The other person declined');
        }
        if (gone) return;
        const sdp = await answer({ name, peer: channel.peer, sdp: m.sdp, unattended: viaUnattended });
        channel.send({ t: 'answer', sdp, proof: Auth.hostProof(key, nonce, m.sdp, sdp) });
      } catch (e) {
        console.error('session failed:', e);
        refuse('Could not start the session');
      }
    };
    channel.send({ t: 'challenge', nonce, salt });
  };
}
module.exports = { createGate };
