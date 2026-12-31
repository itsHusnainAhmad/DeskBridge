// Writes build/icon.png: the same two overlapping screens as the tray icon.
const zlib = require('zlib'), fs = require('fs'), path = require('path');
const S = 512, u = S / 16, rows = [];
const boxes = [[1, 2, 11, 10, [90, 34, 6]], [5, 6, 15, 14, [243, 245, 241]], [6, 7, 15, 14, [255, 106, 0]]];
for (let y = 0; y < S; y++) {
  const row = Buffer.alloc(1 + S * 4);
  for (let x = 0; x < S; x++) for (const [a, b, c, d, rgb] of boxes) if (x >= a * u && x < c * u && y >= b * u && y < d * u) row.set([...rgb, 255], 1 + x * 4);
  rows.push(row);
}
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(zlib.crc32(body), body.length + 4);
  return out;
};
const head = Buffer.alloc(13); head.writeUInt32BE(S, 0); head.writeUInt32BE(S, 4); head.set([8, 6, 0, 0, 0], 8);
fs.writeFileSync(path.join(__dirname, 'icon.png'), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]));
