// Takes the real app screens used in the film, on a demo desktop with demo names.
// Usage: ADB=<adb> APP=<exe> node promo/capture.js <scratch folder>
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path');
const { launch, page, until, sleep, finish } = require('../test/harness');
const OUT = path.join(__dirname, 'shots');
const adb = (...a) => execFileSync(process.env.ADB, a, { maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'ignore'] });
const sh = (c) => adb('shell', c).toString();
const phone = (n) => { fs.writeFileSync(path.join(OUT, n), adb('exec-out', 'screencap', '-p')); console.log('shot', n); };
const nodes = () => { try { sh('rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml'); return [...sh('cat /sdcard/ui.xml').matchAll(/<node [^>]*>/g)].map(([n]) => { const g = (k) => (n.match(new RegExp(` ${k}="([^"]*)"`)) || [])[1] || ''; const [a, b, c, d] = g('bounds').match(/-?\d+/g).map(Number); return { text: g('text'), x: (a + c) >> 1, y: (b + d) >> 1 }; }); } catch { return []; } };
const has = (re) => nodes().find((x) => re.test(x.text));
const tap = async (re, dy = -400) => { const n = await until('on phone: ' + re, () => { const f = has(re); if (!f && dy) sh(`input swipe 360 ${800 - dy / 2} 360 ${800 + dy / 2} 300`); return f; }, 60000); sh(`input tap ${n.x} ${n.y}`); return n; };
const demo = (c) => sh('am broadcast -a com.android.systemui.demo -e command ' + c);

finish((async () => {
  sh('settings put global sysui_demo_allowed 1; settings put global window_animation_scale 0; settings put secure enabled_accessibility_services app.deskbridge/app.deskbridge.ControlService; settings put secure accessibility_enabled 1; am force-stop app.deskbridge; sleep 2; pm grant app.deskbridge android.permission.POST_NOTIFICATIONS; pm grant app.deskbridge android.permission.RECORD_AUDIO');
  demo('enter'); demo('clock -e hhmm 0941'); demo('notifications -e visible false'); demo('battery -e level 100 -e plugged false'); demo('network -e wifi show -e level 4 -e fully true'); demo('network -e mobile hide');
  sh('am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n app.deskbridge/.MainActivity');
  launch('film', 47810, 9331);
  const pc = await page(9331, 'app.html');
  await until('online', () => pc.run(`state.relayStatus==='online'`));
  const me = await pc.run('state');
  const size = (p, width, height) => p.cmd('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: false });
  await size(pc, 1120, 700);
  const snap = async (p, n) => { await sleep(350); fs.writeFileSync(path.join(OUT, n), Buffer.from((await p.cmd('Page.captureScreenshot')).result.data, 'base64')); console.log('shot', n); };
  const demoState = (extra = '{}') => pc.run(`void render({...state,addresses:['192.168.1.20'],recent:[],viewing:null,...(${extra})})`);
  await demoState(); await snap(pc, 'pc-home.png');
  await pc.run(`void($('copyBoth').textContent='Copied')`); await snap(pc, 'pc-copied.png');
  await pc.run(`void($('copyBoth').textContent='Copy ID and password')`);
  await pc.run(`queue.push({sid:'demo',name:'Pixel phone'});nextAsk()`); await snap(pc, 'pc-ask.png');
  await pc.run(`dropAsk('demo')`);
  const three = `{sessions:['Pixel phone','Studio PC','Sara\\'s tablet'].map((name,i)=>({sid:'d'+i,name,perms:{control:i<2,clipboard:true,files:true,audio:i!==1}}))}`;
  await demoState(three); await snap(pc, 'pc-three.png');
  await demoState(`{sessions:[{sid:'d',name:'Pixel phone',perms:{control:true,clipboard:true,files:true,audio:true}}]}`);
  await pc.run(`log('Pixel phone','Can you send me chapter 4?');log('You','Sending it now');$('fileStatus').textContent='Sent Thesis chapter 4.docx'`); await snap(pc, 'pc-chat.png');
  await pc.run(`$('log').replaceChildren();$('fileStatus').textContent=''`);

  /* phone home, before and after one paste */
  await until('phone home', () => has(/^Paste ID and password$/));
  phone('phone-home.png');
  const field = async (re, text) => { const n = await until('field ' + re, () => has(re)); sh(`input tap ${n.x} ${n.y}; input keyevent KEYCODE_MOVE_END; input keyevent ${'KEYCODE_DEL '.repeat(12)}; input text ${text}`); };
  await field(/^(ID or IP address|\d{9})$/, me.id);
  await field(/^(Password shown.*|[a-z2-9]{8})$/, me.password);
  sh('input keyevent KEYCODE_BACK'); await sleep(800);
  phone('phone-filled.png');

  /* phone sees the PC: share the demo desktop instead of this computer's own screen */
  const png = fs.readFileSync(path.join(OUT, 'desktop.png')).toString('base64');
  await pc.run(`window.b64='';1`);
  for (let i = 0; i < png.length; i += 500000) await pc.run(`b64+=${JSON.stringify(png.slice(i, i + 500000))};1`);
  await pc.run(`(async()=>{const bmp=await createImageBitmap(new Blob([Uint8Array.from(atob(b64),c=>c.charCodeAt(0))],{type:'image/png'}));const c=document.createElement('canvas');c.width=1920;c.height=1080;const g=c.getContext('2d');let n=0;setInterval(()=>{g.drawImage(bmp,0,0,1920,1080);g.fillStyle=n++%2?'#c94a0a':'#c84a0a';g.fillRect(0,0,2,2)},80);capture=async()=>c.captureStream(15);return 1})()`);
  await tap(/^Connect$/, 0);
  await until('prompt', () => pc.run(`$('ask').open`), 40000);
  await pc.run(`$('allow').click()`);
  await until('session', () => pc.run('state.sessions.length===1'));
  await sleep(9000);
  phone('phone-viewer.png');
  await tap(/^Full screen$/, 0); await sleep(4000);
  phone('phone-full.png');
  await pc.run(`api.call('session:end',state.sessions[0].sid)`);
  await sleep(1500);

  /* PC sees the phone */
  sh('am force-stop app.deskbridge; sleep 2; settings put secure enabled_accessibility_services app.deskbridge/app.deskbridge.ControlService; settings put secure accessibility_enabled 1; am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n app.deskbridge/.MainActivity');
  await tap(/^Start sharing$/); await tap(/^start( now)?$/i, 0);
  await until('ready', () => has(/^Ready/)); demo('notifications -e visible false');
  const l = nodes(), id = l.find((n) => /^\d{3} \d{3} \d{3}$/.test(n.text)).text, pw = l.find((n) => /^[a-z2-9]{8}$/.test(n.text)).text;
  phone('phone-sharing.png');
  await pc.run(`api.call('connect',{target:'${id}',password:'${pw}'})`);
  const v = await page(9331, 'viewer.html');
  await until('phone prompt', () => has(/^allow$/i)); phone('phone-ask.png');
  await tap(/^allow$/i, 0);
  await until('video', () => v.run(`!video.hidden&&video.currentTime>0`));
  await size(v, 1120, 700); await sleep(3000);
  await snap(v, 'pc-viewer.png');
  demo('exit');
})());
