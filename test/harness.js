// Starts real copies of the app and drives their windows over DevTools.
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os');
const WebSocket = require('ws');
const dir = path.resolve(process.argv[2]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const procs = [];
function launch(name, port, debug) {
  const env = { ...process.env, DESKBRIDGE_PORT: String(port), DESKBRIDGE_TEST: '1' };
  delete env.ELECTRON_RUN_AS_NODE;
  const p = spawn(process.env.APP || require('electron'), [...(process.env.APP ? [] : ['.']), `--user-data-dir=${path.join(dir, name)}`, `--remote-debugging-port=${debug}`], { env, cwd: path.join(__dirname, '..') });
  const log = (d) => { if (!/DevTools listening|^\s*$/.test(d)) console.log(`[${name}]`, String(d).trim().slice(0, 400)); };
  p.stdout.on('data', log); p.stderr.on('data', log);
  procs.push(p);
}
async function until(what, fn, ms = 25000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await Promise.resolve().then(fn).catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error('Timed out: ' + what);
    await sleep(200);
  }
}
fs.mkdirSync(dir, { recursive: true });
const taken = new Set();
async function page(debug, file) {
  const t = await until(file, async () => (await (await fetch(`http://127.0.0.1:${debug}/json`)).json()).find((x) => x.url.includes(file) && !taken.has(x.id)));
  taken.add(t.id);
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => ws.on('open', r));
  let n = 0;
  const wait = new Map();
  ws.on('message', (d) => { const m = JSON.parse(d); wait.get(m.id)?.(m); wait.delete(m.id); });
  const cmd = (method, params = {}) => new Promise((r, no) => { wait.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); setTimeout(() => no(new Error('No reply: ' + (params.expression || method).slice(0, 80))), 8000); });
  const run = async (expression) => {
    const { result } = await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || 'page error');
    return result.result.value;
  };
  const shot = async (name) => { try { fs.writeFileSync(path.join(dir, name), Buffer.from((await cmd('Page.captureScreenshot')).result.data, 'base64')); } catch { console.log('      no screenshot (window hidden)'); } };
  return { run, shot, cmd };
}
const ok = (name, cond, extra = '') => { console.log(cond ? 'PASS' : 'FAIL', name, extra); if (!cond) process.exitCode = 1; };

const finish = (work) => work.catch((e) => { console.log('FAIL', e.message); process.exitCode = 1; }).finally(() => { procs.forEach((p) => p.kill()); setTimeout(() => process.exit(), 800); });
module.exports = { procs, dir, launch, page, until, sleep, ok, finish };
