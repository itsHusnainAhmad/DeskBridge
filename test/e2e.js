// Connects one real copy of the app to another.
// Usage: node test/e2e.js <scratch folder>. Moves the mouse and taps Shift.
const fs = require('fs'), path = require('path'), os = require('os');
const koffi = require('koffi');
const { procs, launch, page, until, sleep, ok, finish } = require('./harness');

finish((async () => {
  launch('host', 47810, 9331);
  launch('guest', 47811, 9332);
  const host = await page(9331, 'app.html'), guest = await page(9332, 'app.html');
  const hs = await until('host state', () => host.run('state'));
  ok('host is listening', !hs.serverError, hs.serverError || '');
  if (process.env.RELAY) {
    for (const p of [host, guest]) {
      await p.run(`api.call('relay', '${process.env.RELAY}')`);
      await until('relay online', () => p.run(`state.relayStatus==='online'`));
    }
    ok('both online at the relay', true);
  }
  await host.shot('1-host.png');

  const err = await guest.run(`api.call('connect', '${hs.id}')`);
  ok(process.env.RELAY ? 'reached through the relay' : 'found by 9-digit ID', err === null, err || '');
  if (err) await guest.run(`api.call('connect', '127.0.0.1:47810')`);
  const v = await page(9332, 'viewer.html');
  await until('viewer scripts', () => v.run(`document.readyState==='complete' && typeof onMessage==='function'`));
  const login = (pw) => v.run(`$('password').value=${JSON.stringify(pw)};$('login').requestSubmit()`);
  await login('wrongpass');
  await until('refusal', () => v.run(`$('status').textContent==='Wrong password'`));
  ok('wrong password refused', !(await host.run(`$('ask').open`)));
  await login(hs.password);
  await until('prompt', () => host.run(`$('ask').open`));
  await host.shot('2-ask.png');
  await host.run(`$('allow').click()`);
  await until('video', () => v.run(`!video.hidden && video.videoWidth>0 && video.currentTime>0`));
  await sleep(2500);
  ok('live video', true, await v.run(`video.videoWidth+'x'+video.videoHeight`));
  const stats = await v.run(`pc.getStats().then(s=>{for(const r of s.values())if(r.type==='inbound-rtp'&&r.kind==='video')return {fps:r.framesPerSecond,decoded:r.framesDecoded}})`);
  console.log('     ', JSON.stringify(stats));
  await v.shot('3-viewer.png');

  const u = koffi.load('user32.dll'), P = koffi.struct('P', { x: 'long', y: 'long' });
  const Get = u.func('bool __stdcall GetCursorPos(_Out_ P *p)'), Set = u.func('bool __stdcall SetCursorPos(int x, int y)');
  const KeyState = u.func('short __stdcall GetAsyncKeyState(int k)'), Metric = u.func('int __stdcall GetSystemMetrics(int i)');
  u.func('bool __stdcall SetProcessDPIAware()')();
  // Both copies share one mouse here. Stop the viewer from echoing the moves this test makes, which would loop.
  await v.run(`video.onpointermove=null;video.onblur=null;window.onblur=null`);
  const before = {}, after = {};
  Get(before);
  // Someone may be using the mouse, so sample right after each move and try several points.
  const w = Metric(0), h = Metric(1), seen = [];
  let hits = 0;
  for (const [x, y] of [[0.5, 0.5], [0.25, 0.25], [0.75, 0.4], [0.3, 0.7], [0.6, 0.6]]) {
    const wx = x * (w - 1), wy = y * (h - 1);
    await v.run(`send({t:'mv',x:${x},y:${y}})`);
    let hit = false;
    for (let i = 0; i < 150 && !hit; i++) { Get(after); hit = Math.abs(after.x - wx) < 3 && Math.abs(after.y - wy) < 3; if (!hit) await sleep(2); }
    if (hit) hits++;
    seen.push(`${after.x},${after.y}/${Math.round(wx)},${Math.round(wy)}`);
  }
  Set(before.x, before.y);
  ok('mouse control', hits >= 4, `${hits}/5 got/expected ${seen.join(' ')}`);
  await v.run(`send({t:'key',c:'ShiftLeft',d:true})`);
  await sleep(200);
  const held = KeyState(0xa0) < 0;
  await v.run(`send({t:'up'})`);
  await sleep(200);
  ok('keyboard control and release', held && KeyState(0xa0) >= 0);

  await v.run(`send({t:'chat',s:'hello from test'})`);
  await until('chat', () => host.run(`$('log').textContent.includes('hello from test')`));
  ok('chat', true);
  const name = `deskbridge-test-${Date.now()}.bin`, target = path.join(os.homedir(), 'Downloads', 'DeskBridge', name);
  await v.run(`files.send([new File([new Uint8Array(3000001).fill(7)],'${name}')])`);
  await until('file', () => host.run(`$('fileStatus').textContent.startsWith('Saved')`));
  const data = fs.readFileSync(target);
  ok('file transfer', data.length === 3000001 && data.every((b) => b === 7));
  fs.unlinkSync(target);

  await host.run(`api.call('perm',{sid:state.sessions[0].sid,name:'control',on:false})`);
  await v.run(`send({t:'key',c:'ShiftLeft',d:true})`);
  await sleep(200);
  ok('control switch blocks input', KeyState(0xa0) >= 0);
  await host.shot('4-connected.png');
  const { execFileSync } = require('child_process');
  const windows = () => Number(execFileSync('powershell', ['-NoProfile', '-Command', `(Add-Type -PassThru -Name W -Namespace D -MemberDefinition '[DllImport("user32.dll")] public static extern IntPtr FindWindowEx(IntPtr p, IntPtr a, string c, string t); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint i); [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h); public static int Count(uint pid){int n=0;IntPtr h=IntPtr.Zero;while((h=FindWindowEx(IntPtr.Zero,h,"Chrome_WidgetWin_1",null))!=IntPtr.Zero){uint i;GetWindowThreadProcessId(h,out i);if(i==pid&&IsWindowVisible(h))n++;}return n;}')::Count(${procs[1].pid})`]).toString());
  const picture = (name) => execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'window-shot.ps1'), '-ProcessId', String(procs[1].pid), '-Out', path.join(path.resolve(process.argv[2]), name)]);
  picture('6-viewing.png');
  const count = windows();
  ok('remote screen opens in the same window', count === 1, `${count} window(s)`);
  await v.run(`$('home').click()`);
  await until('home', () => guest.run(`!$('back').hidden`));
  ok('Home keeps the session', await v.run('live'));
  await guest.run(`$('back').click()`);
  // Someone asks to see the viewing PC: the question must not hide behind the remote screen.
  const gs = await guest.run('state');
  if (!process.env.DESKBRIDGE_NO_LAN) {
    await host.run(`api.call('connect','127.0.0.1:47811')`);
    const w = await page(9331, 'viewer.html');
    await until('second viewer', () => w.run(`document.readyState==='complete' && typeof onMessage==='function'`));
    await w.run(`$('password').value='${gs.password}';$('login').requestSubmit()`);
    await until('prompt on the viewing PC', () => guest.run(`$('ask').open`));
    await sleep(600);
    picture('7-asking.png');
    ok('request shows while viewing', !(await guest.run(`api.call('state').then(s=>s.viewerShown)`)));
    await guest.run(`$('deny').click()`);
    await until('screen returns', () => guest.run(`api.call('state').then(s=>s.viewerShown)`));
    await w.run(`$('leave').click()`);
    await until('viewer gone', () => host.run('state.viewing===null'));
    ok('Back closes the remote screen', true);
  }
  await host.run(`api.call('session:end',state.sessions[0].sid)`);
  await until('disconnect', () => v.run(`$('status').textContent==='Disconnected'`));
  ok('host can disconnect', (await host.run('state.sessions.length')) === 0);
})());
