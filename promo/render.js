// electron render.js out.mp4 [tall]            the whole film (needs score.wav)
// electron render.js sheet.jpg [tall] 1,2,3    stills at those seconds
const { app, BrowserWindow, ipcMain } = require('electron'), path = require('path'), fs = require('fs'), { spawn } = require('child_process');
const [out, ...rest] = process.argv.slice(2), tall = rest.includes('tall'), at = rest.find((r) => /^[\d.,]+$/.test(r)), FPS = 30, SECS = 60;
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { nodeIntegration: true, contextIsolation: false, backgroundThrottling: false } });
  win.webContents.on('console-message', (e) => { if (!/Security Warning/.test(e.message)) console.log(e.message); });
  await win.loadFile(path.join(__dirname, 'film.html'), { query: { tall: tall ? '1' : '0' } });
  await win.webContents.executeJavaScript('ready.then(()=>1)');
  const grab = async (t) => Buffer.from(await win.webContents.executeJavaScript(`grab(${t})`));
  if (at) { for (const s of at.split(',')) fs.writeFileSync(out.replace('.jpg', `-${s}.jpg`), await grab(+s)); return app.quit(); }
  const ff = spawn(require('ffmpeg-static'), ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-r', String(FPS), '-i', '-', '-i', path.join(__dirname, 'score.wav'), '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-pix_fmt', 'yuv420p', '-vf', 'scale=in_range=full:out_range=tv,format=yuv420p', '-color_range', 'tv', '-c:a', 'aac', '-b:a', '256k', '-shortest', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const start = Date.now();
  for (let i = 0; i < FPS * SECS; i++) {
    if (!ff.stdin.write(await grab(i / FPS))) await new Promise((r) => ff.stdin.once('drain', r));
    if (i % 300 === 299) console.log(`${i + 1} frames, ${Math.round((Date.now() - start) / 1000)} s`);
  }
  ff.stdin.end(); ff.on('close', (c) => { console.log('ffmpeg', c); app.exit(c); });
});
