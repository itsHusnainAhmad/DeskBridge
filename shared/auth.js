// Password proof shared by the host (Node) and the viewer (browser).
// Pure JS because crypto.subtle is unavailable on http:// LAN pages.
// The proof covers both DTLS fingerprints, so a relay that swaps them is detected.
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.Auth = make();
})(typeof self !== 'undefined' ? self : this, function () {
  const K = new Uint32Array(64), H0 = new Uint32Array(8);
  for (let n = 2, i = 0; i < 64; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; }
    if (!prime) continue;
    const frac = (x) => ((x - Math.floor(x)) * 4294967296) >>> 0;
    if (i < 8) H0[i] = frac(Math.sqrt(n));
    K[i++] = frac(Math.cbrt(n));
  }
  const W = new Uint32Array(64);
  const utf8 = (s) => new TextEncoder().encode(s);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));

  function sha256(msg) {
    const len = msg.length;
    const buf = new Uint8Array(((len + 72) >> 6) << 6);
    buf.set(msg);
    buf[len] = 0x80;
    const view = new DataView(buf.buffer);
    view.setUint32(buf.length - 8, Math.floor(len / 536870912));
    view.setUint32(buf.length - 4, (len << 3) >>> 0);
    const h = new Uint32Array(H0);
    for (let off = 0; off < buf.length; off += 64) {
      for (let i = 0; i < 16; i++) W[i] = view.getUint32(off + i * 4);
      for (let i = 16; i < 64; i++) {
        const a = W[i - 15], b = W[i - 2];
        W[i] = W[i - 16] + (rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3)) + W[i - 7] + (rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10));
      }
      let [a, b, c, d, e, f, g, x] = h;
      for (let i = 0; i < 64; i++) {
        const t1 = (x + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0;
        const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        x = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += x;
    }
    const out = new Uint8Array(32), ov = new DataView(out.buffer);
    for (let i = 0; i < 8; i++) ov.setUint32(i * 4, h[i]);
    return out;
  }

  function hmac(key, msg) {
    if (key.length > 64) key = sha256(key);
    const inner = new Uint8Array(64 + msg.length).fill(0x36, 0, 64);
    const outer = new Uint8Array(96).fill(0x5c, 0, 64);
    for (let i = 0; i < key.length; i++) { inner[i] ^= key[i]; outer[i] ^= key[i]; }
    inner.set(msg, 64);
    outer.set(sha256(inner), 64);
    return sha256(outer);
  }

  const toHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  const fromHex = (s) => Uint8Array.from(s.match(/../g) || [], (x) => parseInt(x, 16));

  // PBKDF2-HMAC-SHA256, single 32-byte block.
  function derive(password, salt, rounds = 20000) {
    const key = utf8(password), s = utf8(salt);
    const first = new Uint8Array(s.length + 4);
    first.set(s);
    first[s.length + 3] = 1;
    let u = hmac(key, first);
    const out = Uint8Array.from(u);
    for (let i = 1; i < rounds; i++) {
      u = hmac(key, u);
      for (let j = 0; j < 32; j++) out[j] ^= u[j];
    }
    return toHex(out);
  }

  // Every fingerprint in the SDP counts, so an extra one cannot slip through.
  function fingerprint(sdp) {
    const all = [...String(sdp).matchAll(/^a=fingerprint:(\S+) (\S+)/gim)].map((m) => (m[1] + ' ' + m[2]).toLowerCase());
    if (!all.length) throw new Error('SDP has no fingerprint');
    return [...new Set(all)].sort().join(',');
  }

  const viewerProof = (key, nonce, offer) =>
    toHex(hmac(fromHex(key), utf8(['viewer', nonce, fingerprint(offer)].join('|'))));
  const hostProof = (key, nonce, offer, answer) =>
    toHex(hmac(fromHex(key), utf8(['host', nonce, fingerprint(offer), fingerprint(answer)].join('|'))));

  return { sha256, hmac, toHex, utf8, derive, fingerprint, viewerProof, hostProof };
});
