// Connections end only on Disconnect, and the phone can send files and messages while it shares. Same setup as phone.js.
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os');
const { procs, dir, launch, page, until, sleep, ok, finish } = require('./harness');
const adb = (...a) => execFileSync(process.env.ADB, a, { maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'ignore'] });
const sh = (c) => adb('shell', c).toString();
const shot = (n) => fs.writeFileSync(path.join(dir, n), adb('exec-out', 'screencap', '-p'));
const nodes = () => { try { sh('rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml'); return [...sh('cat /sdcard/ui.xml').matchAll(/<node [^>]*>/g)].map(([n]) => { const g = (k) => (n.match(new RegExp(` ${k}="([^"]*)"`)) || [])[1] || ''; const [a, b, c, d] = g('bounds').match(/-?\d+/g).map(Number); return { text: g('text'), x: (a + c) >> 1, y: (b + d) >> 1 }; }); } catch { return []; } };
const has = (re) => nodes().find((x) => re.test(x.text));
// Scrolls down when the text is not on screen.
const tap = async (re) => { const n = await until('on phone: ' + re, () => { const f = has(re); if (!f) sh('input swipe 360 1000 360 600 300'); return f; }, 60000); sh(`input tap ${n.x} ${n.y}`); return n; };
const back = () => sh('input keyevent KEYCODE_BACK');

finish((async () => {
  sh('cmd statusbar collapse; am force-stop app.deskbridge; sleep 3; pm grant app.deskbridge android.permission.POST_NOTIFICATIONS; settings delete secure enabled_accessibility_services; logcat -b crash -c; input keyevent KEYCODE_HOME');
  const name = 'from-phone-' + Date.now() + '.txt';
  sh(`echo hello from the phone > /sdcard/Download/${name}; content call --method scan_file --uri content://media --arg /sdcard/Download/${name}`);
  sh('am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n app.deskbridge/.MainActivity');
  launch('host', 47810, 9331);
  const pc = await page(9331, 'app.html');
  await until('PC online', () => pc.run(`state.relayStatus==='online'`));
  const sessions = () => pc.run('state.sessions.length');

  /* phone watches PC */
  const me = await pc.run('state');
  await tap(/^(ID or IP address|\d{9})$/);
  sh('input keyevent KEYCODE_MOVE_END; input keyevent ' + 'KEYCODE_DEL '.repeat(12));
  sh('input text ' + me.id);
  await tap(/^Password shown/);
  sh('input text ' + me.password);
  back();
  await tap(/^Connect$/);
  await until('prompt', () => pc.run(`$('ask').open`), 40000);
  await pc.run(`$('allow').click()`);
  await until('session', async () => (await sessions()) === 1);
  await until('toolbar', () => has(/^Home$/));
  back();
  await until('return button', () => has(/^Return to/));
  shot('s1-home.png');
  ok('Back shows home and stays connected', (await sessions()) === 1);
  back();
  await sleep(1500);
  sh('input keyevent KEYCODE_HOME');
  await sleep(75000);
  const frames = () => pc.run(`(async()=>{for(const l of links.values())for(const r of (await l.pc.getStats()).values())if(r.type==='remote-inbound-rtp'&&r.kind==='video')return r.timestamp})()`);
  const f1 = await frames(); await sleep(6000); const f2 = await frames();
  ok('still connected after 75 s in the background', (await sessions()) === 1 && f2 > f1);
  ok('notification offers Disconnect', /Connected to/.test(sh('dumpsys notification --noredact | grep android.title')));
  sh('am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n app.deskbridge/.MainActivity');
  await tap(/^Return to/);
  await until('toolbar again', () => has(/^Full screen$/));
  await sleep(1500);
  shot('s2-returned.png');
  back();
  await tap(/^Disconnect$/);
  await until('session over', async () => (await sessions()) === 0);
  ok('Disconnect ends it', true);

  /* phone shares to PC */
  await tap(/^Start sharing$/);
  await tap(/^start( now)?$/i);
  await until('ready', () => has(/^Ready/));
  const l = nodes(), id = l.find((n) => /^\d{3} \d{3} \d{3}$/.test(n.text)).text, pw = l.find((n) => /^[a-z2-9]{8}$/.test(n.text)).text;
  await pc.run(`api.call('connect','${id}')`);
  const v = await page(9331, 'viewer.html');
  await until('viewer', () => v.run(`document.readyState==='complete'&&typeof onMessage==='function'`));
  await v.run(`$('password').value='${pw}';$('login').requestSubmit()`);
  await tap(/^allow$/i);
  await until('video', () => v.run(`!video.hidden&&video.currentTime>0`));
  ok('View only label', await v.run(`!$('viewonly').hidden`));
  await v.run(`$('chatText').value='hello from PC';$('chatForm').requestSubmit()`);
  sh('input swipe 360 1000 360 300 300');
  await until('chat on phone', () => { const f = has(/hello from PC/); if (!f) sh('input swipe 360 1000 360 600 300'); return f; }, 60000);
  ok('PC message shows on the sharing phone', true);
  await tap(/^Message$/);
  sh('input text hi-from-phone');
  back();
  await tap(/^Send message$/);
  await until('chat on PC', () => v.run(`$('log').textContent.includes('hi-from-phone')`));
  ok('sharing phone can message', true);
  shot('s3-sharing.png');
  sh('input keyevent KEYCODE_HOME');
  await sleep(1000);
  sh('cmd statusbar expand-notifications');
  await sleep(1500);
  shot('s4-notification.png');
  ok('notification offers Send file', /Send file/.test(sh('dumpsys notification --noredact')));
  sh('cmd statusbar collapse');
  sh('am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n app.deskbridge/.MainActivity');
  await tap(/^Send file$/);
  await sleep(3000);
  shot('s5-picker.png');
  await tap(new RegExp('^' + name.slice(0, 20)));
  const got = path.join(os.homedir(), 'Downloads', 'DeskBridge', name);
  await until('file on PC', () => fs.existsSync(got), 30000);
  await sleep(1000);
  ok('sharing phone sends a file', fs.readFileSync(got, 'utf8').trim() === 'hello from the phone');
  fs.unlinkSync(got);
  // The X on the PC window hides it like Home does
  execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${procs[0].pid}).CloseMainWindow()`]);
  await sleep(3000);
  ok('closing the PC window keeps the connection', await v.run('live && ctl.readyState==="open"'));
  for (let i = 0; i < 3; i++) sh('input swipe 360 500 360 1200 300'); // the button is above the message box
  await tap(/^Disconnect /);
  await until('PC told', () => v.run('!live'));
  ok('phone can disconnect one person and keep sharing', !!(await until('ready again', () => has(/^Ready/))));
  ok('no crashes', !adb('logcat', '-d', '-b', 'crash').toString().includes('app.deskbridge'));
})());
