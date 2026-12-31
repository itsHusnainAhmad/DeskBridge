// PC <-> phone, with a phone or emulator on adb that has the debug APK installed.
// Usage: ADB=<path to adb> node test/phone.js <scratch folder>
const { execFileSync, spawn } = require('child_process');
const fs = require('fs'), path = require('path');
const koffi = require('koffi');
const { procs, dir, launch, page, until, sleep, ok, finish } = require('./harness');
const adb = (...a) => execFileSync(process.env.ADB, a, { maxBuffer: 1e8 });
const sh = (c) => adb('shell', c).toString();
const shot = (n) => fs.writeFileSync(path.join(dir, n), adb('exec-out', 'screencap', '-p'));
function nodes() {
  sh('uiautomator dump /sdcard/ui.xml');
  return [...sh('cat /sdcard/ui.xml').matchAll(/<node [^>]*>/g)].map(([n]) => {
    const get = (k) => (n.match(new RegExp(` ${k}="([^"]*)"`)) || [])[1] || '';
    const [x0, y0, x1, y1] = get('bounds').match(/-?\d+/g).map(Number);
    return { text: get('text'), desc: get('content-desc'), cls: get('class'), id: get('resource-id'), x: (x0 + x1) >> 1, y: (y0 + y1) >> 1, box: [x0, y0, x1, y1] };
  });
}
const node = (what, ms) => until('on phone: ' + what, () => nodes().find((n) => new RegExp(what).test(n.text)), ms);
const tap = async (what, ms) => { const n = await node(what, ms); sh(`input tap ${n.x} ${n.y}`); return n; };

finish((async () => {
  sh('cmd statusbar collapse; am force-stop app.deskbridge; pm grant app.deskbridge android.permission.POST_NOTIFICATIONS; settings delete secure enabled_accessibility_services');
  sh('am start -n app.deskbridge/.MainActivity');
  launch('host', 47810, 9331);
  const pc = await page(9331, 'app.html');
  await until('PC online at relay', () => pc.run(`state.relayStatus==='online'`));
  const me = await pc.run('state');

  /* phone controls PC */
  await tap('^(ID or IP address|\\d{9})$');
  sh('input keyevent KEYCODE_MOVE_END; input keyevent ' + 'KEYCODE_DEL '.repeat(12));
  sh('input text ' + me.id);
  await tap('^Password shown');
  sh('input text ' + me.password);
  sh('input keyevent KEYCODE_BACK');
  await tap('^Connect$');
  await until('prompt on PC', () => pc.run(`$('ask').open`), 40000);
  await pc.run(`$('allow').click()`);
  await until('session', () => pc.run('state.sessions.length===1'));
  await sleep(6000);
  shot('p1-phone-sees-pc.png');
  const bar = nodes();
  ok('phone sees the PC', bar.some((n) => n.text === 'Keyboard'));
  // Work out where the PC picture is: centred, 16:9, inside the biggest view.
  const [L, T, R, B] = bar.filter((n) => /TextureView|FrameLayout|View$/.test(n.cls)).map((n) => n.box).sort((a, b) => (b[2] - b[0]) * (b[3] - b[1]) - (a[2] - a[0]) * (a[3] - a[1]))[0];
  const top = Math.max(...bar.filter((n) => n.text === 'Keyboard').map((n) => n.box[3])) + 6;
  const d = me.displays.find((x) => x.primary), k = (R - L) / d.width, picH = d.height * k, picY = top + (B - top - picH) / 2;
  const u = koffi.load('user32.dll'), P = koffi.struct('P', { x: 'long', y: 'long' });
  u.func('bool __stdcall SetProcessDPIAware()')();
  const Get = u.func('bool __stdcall GetCursorPos(_Out_ P *p)'), Set = u.func('bool __stdcall SetCursorPos(int x, int y)');
  const before = {}, now = {};
  Get(before);
  // The person at this PC may be using the mouse, so watch the whole swipe instead of its end.
  let hits = 0, seen = '';
  const swipe = spawn(process.env.ADB, ['shell', `input swipe ${L + 200} ${Math.round(picY + picH * 0.3)} ${L + 540} ${Math.round(picY + picH * 0.6)} 1200`]);
  for (let i = 0; i < 700; i++) {
    Get(now);
    const f = (now.x * k - 200) / 340;
    if (f > 0.1 && f <= 1.05 && Math.abs(now.y / d.height - (0.3 + 0.3 * f)) < 0.03) { hits++; seen = `${now.x},${now.y}`; }
    await sleep(4);
  }
  swipe.kill();
  ok('phone moves the PC mouse', hits > 20, `${hits} samples on the swipe line, last ${seen}`);
  const Find = u.func('void* __stdcall FindWindowExW(void *p, void *after, str16 cls, str16 title)'), Pid = u.func('uint32 __stdcall GetWindowThreadProcessId(void *w, _Out_ uint32 *pid)');
  const Show = u.func('bool __stdcall ShowWindow(void *w, int how)');
  const Place = u.func('bool __stdcall SetWindowPos(void *w, intptr after, int x, int y, int cx, int cy, uint32 flags)');
  for (let w = null; (w = Find(null, w, null, 'DeskBridge')); ) { const pid = [0]; Pid(w, pid); if (pid[0] !== procs[0].pid) continue; Show(w, 4); Place(w, -1, 60, 60, 0, 0, 0x51); } // on top, same size, shown, not activated
  await sleep(800);
  // Click only on our own window, which is on top now, and type only once it has focus.
  await pc.run(`$('target').value='';$('target').blur()`);
  const spot = await pc.run(`(()=>{const r=$('target').getBoundingClientRect(),s=devicePixelRatio;return {x:(screenX+(outerWidth-innerWidth)/2+r.x+r.width/2)*s,y:(screenY+outerHeight-innerHeight-(outerWidth-innerWidth)/2+r.y+r.height/2)*s}})()`);
  {
    // Count clicks that arrive exactly where the phone tapped; the owner's own mouse can steal focus in between.
    await pc.run(`window.taps=[];addEventListener('mousedown',e=>taps.push([e.clientX,e.clientY,e.target.id]),true)`);
    let hit = false;
    for (let i = 0; i < 3; i++) {
      sh(`input tap ${Math.round(L + spot.x * k)} ${Math.round(picY + spot.y * k)}`);
      await sleep(500);
      hit = await pc.run(`document.activeElement===$('target')&&document.hasFocus()`);
      Get(now);
      console.log('      tap', i + 1, 'focused:', hit, 'arrived:', await pc.run('JSON.stringify(taps)'), 'aimed:', Math.round(spot.x), Math.round(spot.y), 'pointer:', now.x, now.y, 'window:', await pc.run('JSON.stringify([screenX,screenY,document.visibilityState])'));
      if (hit) break;
    }
    ok('phone tap clicks on the PC', hit);
    if (hit) { sh('input text Abc9'); await sleep(1000); const got = await pc.run(`$('target').value`); ok('phone types on the PC', got === 'Abc9', got); await pc.run(`$('target').value=''`); }
  }
  Set(before.x, before.y);
  await pc.run(`$('file').files=(()=>{const t=new DataTransfer();t.items.add(new File([new Uint8Array(2000003).fill(9)],'from-pc.bin'));return t.files})();$('file').onchange()`);
  const size = await until('file on phone', () => sh('stat -c %s /sdcard/Download/DeskBridge/from-pc.bin 2>/dev/null').trim() || null);
  await sleep(1500);
  ok('PC file saved on the phone', sh('stat -c %s /sdcard/Download/DeskBridge/from-pc.bin').trim() === '2000003', size);
  sh('rm -f /sdcard/Download/DeskBridge/from-pc*.bin');
  await pc.run(`api.call('session:end',state.sessions[0].sid)`);
  await node('Disconnected');
  ok('phone told when the PC disconnects', true);

  /* PC controls phone */
  sh('am force-stop app.deskbridge; settings put secure enabled_accessibility_services app.deskbridge/app.deskbridge.ControlService; settings put secure accessibility_enabled 1');
  sh('am start -n app.deskbridge/.MainActivity');
  await node('^Paste ID and password$');
  if (!nodes().some((n) => n.text === 'Start sharing')) sh('input swipe 360 1100 360 600 300');
  await tap('^Start sharing$');
  await sleep(2000);
  shot('p2-consent.png');
  const one = nodes().find((n) => /single app|one app/i.test(n.text));
  if (one) { sh(`input tap ${one.x} ${one.y}`); await tap('[Ee]ntire screen'); }
  await tap('^(Start|START)( now| NOW)?$');
  await node('^Ready');
  shot('p3-sharing.png');
  const list = nodes(), id = list.find((n) => /^\d{3} \d{3} \d{3}$/.test(n.text)).text, pw = list.find((n) => /^[a-z2-9]{8}$/.test(n.text)).text;
  const err = await pc.run(`api.call('connect','${id}')`);
  if (err) throw new Error(err);
  const v = await page(9331, 'viewer.html');
  await until('viewer scripts', () => v.run(`document.readyState==='complete'&&typeof onMessage==='function'`));
  const login = (p) => v.run(`$('password').value='${p}';$('login').requestSubmit()`);
  await login('wrongpass');
  await until('refusal', () => v.run(`$('status').textContent==='Wrong password'`));
  ok('phone refuses a wrong password', true);
  await login(pw);
  await tap('^(Allow|ALLOW)$');
  await until('phone video', () => v.run(`!video.hidden&&video.videoWidth>0&&video.currentTime>0`));
  ok('PC sees the phone', true, await v.run(`video.videoWidth+'x'+video.videoHeight`));
  ok('phone allows control', await until('info', () => v.run('perms.control===true')));
  const click = async (x, y, b = 0) => { await v.run(`send({t:'btn',b:${b},d:true,x:${x},y:${y}})`); await sleep(60); await v.run(`send({t:'btn',b:${b},d:false,x:${x},y:${y}})`); };
  const [W, H] = sh('wm size').match(/(\d+)x(\d+)/).slice(1).map(Number);
  const pwField = nodes().find((n) => /^ID or IP|^\d{9}$/.test(n.text) && /EditText/.test(n.cls));
  await click(pwField.x / W, pwField.y / H);
  await sleep(1500);
  for (const c of ['Backspace', ...Array(12).fill('Backspace'), 'Digit7', 'Digit5', 'Digit3']) { await v.run(`send({t:'key',c:'${c}',d:true});send({t:'key',c:'${c}',d:false})`); await sleep(120); }
  await sleep(800);
  ok('PC taps and types on the phone', nodes().some((n) => n.text === '753'));
  await v.shot('p4-pc-sees-phone.png');
  shot('p5-phone.png');
  await click(0.5, 0.5, 1);
  await sleep(2000);
  ok('PC middle click goes Home', /mCurrentFocus=.*launcher/i.test(sh('dumpsys window | grep mCurrentFocus')));
  sh('cmd statusbar expand-notifications');
  await tap('^(Stop sharing|STOP SHARING)$');
  await until('viewer closed', () => v.run(`$('login').hidden===false`));
  ok('Stop sharing cuts the PC off', true);
  const crash = adb('logcat', '-d', '-b', 'crash').toString();
  ok('no crashes', !crash.includes('app.deskbridge'), crash.slice(0, 1500));
})());
