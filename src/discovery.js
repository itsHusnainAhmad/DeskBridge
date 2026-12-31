// Finds a 9-digit ID on the local network over UDP, so LAN use needs no server.
const dgram = require('dgram');
const os = require('os');
const PORT = 47801;

function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
      const ip = a.address.split('.').map(Number), mask = a.netmask.split('.').map(Number);
      out.push({
        name, address: a.address,
        broadcast: ip.map((v, i) => (v & mask[i]) | (~mask[i] & 255)).join('.'),
        virtual: /vethernet|virtual|vmware|vpn|tap|tun|wsl|bluetooth/i.test(name),
      });
    }
  }
  return out.sort((a, b) => a.virtual - b.virtual);
}

function answerQueries(id, port) {
  const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  s.on('error', () => s.close());
  s.on('message', (data, from) => {
    try {
      const m = JSON.parse(data);
      if (m.app === 'deskbridge' && m.find === id) s.send(JSON.stringify({ app: 'deskbridge', id, port }), from.port, from.address);
    } catch {}
  });
  s.bind(PORT);
  return s;
}

function find(id, ms = 1500) {
  return new Promise((resolve) => {
    const s = dgram.createSocket('udp4');
    const done = (r) => { clearTimeout(timer); try { s.close(); } catch {} resolve(r); };
    const timer = setTimeout(() => done(null), ms);
    s.on('error', () => done(null));
    s.on('message', (data, from) => {
      try {
        const m = JSON.parse(data);
        if (m.app === 'deskbridge' && m.id === id && Number.isInteger(m.port)) done({ host: from.address, port: m.port });
      } catch {}
    });
    s.bind(0, () => {
      s.setBroadcast(true);
      const q = JSON.stringify({ app: 'deskbridge', find: id });
      for (const a of lanAddresses()) s.send(q, PORT, a.broadcast, () => {});
    });
  });
}
module.exports = { lanAddresses, answerQueries, find };
