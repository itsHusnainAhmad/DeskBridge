// Idle strangers must not be able to keep people away from a phone. The phone must be sharing.
// Usage: node test/phone-flood.js <phone ID>
const WebSocket = require('ws');
const url = new URL('/ws?id=' + process.argv[2], require('../src/defaults.json').relayUrl);
const dial = () => new Promise((r) => { const w = new WebSocket(url); w.on('message', (d) => r({ w, t: JSON.parse(d).t })); w.on('error', () => r({ w })); setTimeout(() => r({ w, t: 'nothing' }), 5000); });
(async () => {
  const all = [];
  for (let i = 0; i < 8; i++) all.push(await dial());
  const during = await dial();
  await new Promise((r) => setTimeout(r, 22000));
  const after = await dial();
  console.log(after.t === 'challenge' ? 'PASS' : 'FAIL', 'phone frees places held by idle strangers', `first ${all.map((x) => x.t).join(',')}; ninth ${during.t}; after 22 s ${after.t}`);
  [...all, during, after].forEach((x) => x.w.terminate());
  process.exit(after.t === 'challenge' ? 0 : 1);
})();
