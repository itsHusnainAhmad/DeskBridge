// Live touch from the PC, and zoom, panning and full screen on the phone. Same setup as phone.js, on an emulator (needs adb root).
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path');
const { dir, launch, page, until, sleep, ok, finish } = require('./harness');
const adb = (...a) => execFileSync(process.env.ADB, a, { maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'ignore'] });
const sh = (c) => adb('shell', c).toString();
const shot = (n) => fs.writeFileSync(path.join(dir, n), adb('exec-out', 'screencap', '-p'));
const nodes = () => { sh('uiautomator dump /sdcard/ui.xml'); return [...sh('cat /sdcard/ui.xml').matchAll(/<node [^>]*>/g)].map(([n]) => { const g = (k) => (n.match(new RegExp(` ${k}="([^"]*)"`)) || [])[1] || ''; const [a, b, c, d] = g('bounds').match(/-?\d+/g).map(Number); return { text: g('text'), x: (a + c) >> 1, y: (b + d) >> 1 }; }); };
const tap = async (re) => { const n = await until('on phone: ' + re, () => nodes().find((x) => re.test(x.text))); sh(`input tap ${n.x} ${n.y}`); return n; };
const [W, H] = sh('wm size').match(/(\d+)x(\d+)/).slice(1).map(Number);

finish((async () => {
  sh('cmd statusbar collapse; am force-stop app.deskbridge; sleep 3; pm grant app.deskbridge android.permission.POST_NOTIFICATIONS; settings put secure enabled_accessibility_services app.deskbridge/app.deskbridge.ControlService; settings put secure accessibility_enabled 1; settings put system pointer_location 0');
  sh('am start -n app.deskbridge/.MainActivity');
  launch('host', 47810, 9331);
  const pc = await page(9331, 'app.html');
  await until('PC online', () => pc.run(`state.relayStatus==='online'`));

  /* PC to phone: does the page follow while the button is still down? */
  await tap(/^Start sharing$/);
  await tap(/^start( now)?$/i);
  await until('ready', () => nodes().some((n) => /^Ready/.test(n.text)));
  const l = nodes(), id = l.find((n) => /^\d{3} \d{3} \d{3}$/.test(n.text)).text, pw = l.find((n) => /^[a-z2-9]{8}$/.test(n.text)).text;
  await pc.run(`api.call('connect','${id}')`);
  const v = await page(9331, 'viewer.html');
  await until('viewer', () => v.run(`document.readyState==='complete'&&typeof onMessage==='function'`));
  await v.run(`$('password').value='${pw}';$('login').requestSubmit()`);
  await tap(/^allow$/i);
  await until('video', () => v.run(`!video.hidden&&video.currentTime>0`)).catch(async (e) => {
    shot('novideo.png');
    console.log(await v.run(`JSON.stringify({text:document.body.innerText.slice(0,300),pc:pc&&pc.connectionState,ice:pc&&pc.iceConnectionState,live,t:video.currentTime})`));
    throw e;
  });
  sh('am force-stop com.android.settings; am start -a android.settings.SETTINGS');
  await until('control', () => v.run('perms.control===true'));
  await sleep(7000); // Android drops touches while a window is still opening
  // Reads the phone's own list position without uiautomator, which would switch the control service off.
  const pos = () => adb('exec-out', 'screencap', '-p');
  const send = (m) => v.run(`send(${JSON.stringify(m)})`);
  // A real mouse passing over the test window would steer the same finger, so count it instead of sending it.
  await v.run(`window.stray=0;video.onpointermove=()=>{window.stray++};video.onpointerdown=video.onpointerup=video.onwheel=null`);
  shot('t1-before.png');
  await send({ t: 'btn', b: 0, d: true, x: 0.5, y: 0.8 });
  const a = pos();
  for (let i = 1; i <= 12; i++) { await send({ t: 'mv', x: 0.5, y: 0.8 - i * 0.02 }); await sleep(25); }
  await sleep(300);
  shot('t2-held-1.png');
  const b = pos();
  for (let i = 1; i <= 12; i++) { await send({ t: 'mv', x: 0.5, y: 0.56 - i * 0.02 }); await sleep(25); }
  await sleep(300);
  shot('t3-held-2.png');
  const c = pos();
  await send({ t: 'btn', b: 0, d: false, x: 0.5, y: 0.32 });
  ok('phone scrolls while the PC button is still held', !a.equals(b) && !b.equals(c), 'real mouse moves over the window: ' + (await v.run('stray')));
  await sleep(1500);
  sh('am force-stop com.android.settings; am start -a android.settings.SETTINGS');
  await sleep(7000);
  const top = () => (sh('dumpsys activity activities | grep -m1 topResumedActivity').match(/\/(\S+)/) || [])[1];
  const first = top();
  await send({ t: 'btn', b: 0, d: true, x: 0.5, y: 0.67 });
  await sleep(60);
  await send({ t: 'btn', b: 0, d: false, x: 0.5, y: 0.67 });
  await sleep(2500);
  ok('a click is a tap', top() !== first, first + ' -> ' + top());
  await send({ t: 'btn', b: 2, d: false, x: 0.5, y: 0.5 });
  await sleep(3000);
  const d = pos();
  for (let i = 0; i < 6; i++) { await send({ t: 'wh', dx: 0, dy: 120 }); await sleep(30); }
  await sleep(900);
  ok('wheel scrolls the phone', !d.equals(pos()));
  shot('t4-wheel.png');
  sh('am start -n app.deskbridge/.MainActivity');
  await sleep(1500);
  await v.run(`$('phone').children[1].click()`);
  await sleep(1500);
  ok('Phone home button', /launcher/i.test(sh('dumpsys window | grep mCurrentFocus')));
  await v.run(`$('end').click()`);
  sh('am force-stop app.deskbridge; am start -n app.deskbridge/.MainActivity');

  /* phone to PC: zoom, pan, full screen, by real two-finger touches */
  const me = await pc.run('state');
  await tap(/^(ID or IP address|\d{9})$/);
  sh('input keyevent KEYCODE_MOVE_END; input keyevent ' + 'KEYCODE_DEL '.repeat(12));
  sh('input text ' + me.id);
  await tap(/^Password shown/);
  sh('input text ' + me.password + '; input keyevent KEYCODE_BACK');
  await tap(/^Connect$/);
  await until('prompt', () => pc.run(`$('ask').open`), 40000);
  await pc.run(`$('allow').click()`);
  await until('session', () => pc.run('state.sessions.length===1'));
  await sleep(5000);
  adb('root'); await sleep(2500); adb('wait-for-device');
  const node = sh('getevent -lp 2>/dev/null').split('add device').find((x) => /"virtio_input_multi_touch_1"/.test(x)).match(/\/dev\/input\/event\d+/)[0], MAX = 32767;
  const ev = (t, c, val) => { const b = Buffer.alloc(24); b.writeUInt16LE(t, 16); b.writeUInt16LE(c, 18); b.writeInt32LE(val, 20); return b; };
  const at = (i, [x, y]) => [ev(3, 47, i), ev(3, 53, Math.round(x / W * MAX)), ev(3, 54, Math.round(y / H * MAX))];
  // Each frame is one block; dd copies them one by one with a short pause between.
  const gesture = (from, to, steps = 14) => {
    const frames = [[...from.flatMap((p, i) => [ev(3, 47, i), ev(3, 57, 100 + i), ...at(i, p).slice(1), ev(3, 58, 50)]), ev(1, 330, 1)]];
    for (let k = 1; k <= steps; k++) frames.push(from.flatMap((p, i) => at(i, [p[0] + (to[i][0] - p[0]) * k / steps, p[1] + (to[i][1] - p[1]) * k / steps])));
    frames.push([...from.flatMap((_, i) => [ev(3, 47, i), ev(3, 57, -1)]), ev(1, 330, 0)]);
    let cmd = 'cd /data/local/tmp;';
    frames.forEach((f, i) => { fs.writeFileSync(path.join(dir, 'f'), Buffer.concat([...f, ev(0, 0, 0)])); adb('push', path.join(dir, 'f'), '/data/local/tmp/f' + i); cmd += `cat f${i} > ${node}; sleep 0.02;`; });
    sh(cmd);
  };
  shot('t5-fit.png');
  gesture([[320, 800], [400, 800]], [[120, 800], [600, 800]]);
  await sleep(700);
  shot('t6-pinched.png');
  gesture([[600, 800]], [[150, 800]]);
  await sleep(700);
  shot('t7-moved.png');
  await tap(/^Full screen$/);
  await sleep(3000);
  shot('t8-full.png');
  sh('input keyevent KEYCODE_BACK');
  await sleep(2500);
  shot('t9-back.png');
  ok('Back leaves full screen and stays connected', (await pc.run('state.sessions.length')) === 1);
  ok('no crashes', !adb('logcat', '-d', '-b', 'crash').toString().includes('app.deskbridge'));
})());
