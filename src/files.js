// Received files go to Downloads/DeskBridge under a safe, unused name.
const fs = require('fs');
const path = require('path');

function safeName(name) {
  let n = path.win32.basename(String(name)).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').slice(0, 180);
  if (!n || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n)) n = '_' + n;
  return n;
}

async function createReceiver(dir, name, size) {
  if (!Number.isSafeInteger(size) || size < 0) throw new Error('Bad file size');
  await fs.promises.mkdir(dir, { recursive: true });
  const { name: base, ext } = path.parse(safeName(name));
  let handle, file;
  for (let i = 0; !handle; i++) {
    file = path.join(dir, i ? `${base} (${i})${ext}` : base + ext);
    try { handle = await fs.promises.open(file, 'wx'); } catch (e) { if (e.code !== 'EEXIST' || i > 999) throw e; }
  }
  let got = 0;
  const abort = async () => { await handle.close().catch(() => {}); await fs.promises.unlink(file).catch(() => {}); };
  return {
    file, abort,
    async write(chunk) {
      if (got + chunk.length > size) throw new Error('File is larger than announced');
      got += chunk.length;
      await handle.writeFile(chunk);
    },
    async finish() {
      if (got !== size) { await abort(); throw new Error('File arrived incomplete'); }
      await handle.close();
      return file;
    },
  };
}
module.exports = { createReceiver, safeName };
