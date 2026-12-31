// Sound in both directions, and the ID and password as one paste. Same setup as phone.js.
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path');
const { dir, launch, page, until, sleep, ok, finish } = require('./harness');
const adb = (...a) => execFileSync(process.env.ADB, a, { maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'ignore'] });
const sh = (c) => adb('shell', c).toString();
const shot = (n) => fs.writeFileSync(path.join(dir, n), adb('exec-out', 'screencap', '-p'));
const nodes = () => { try { sh('rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml'); return [...sh('cat /sdcard/ui.xml').matchAll(/<node [^>]*>/g)].map(([n]) => { const g = (k) => (n.match(new RegExp(` ${k}="([^"]*)"`)) || [])[1] || ''; const [a, b, c, d] = g('bounds').match(/-?\d+/g).map(Number); return { text: g('text'), x: (a + c) >> 1, y: (b + d) >> 1 }; }); } catch { return []; } };
const has = (re) => nodes().find((x) => re.test(x.text));
const tap = async (re, dy = -400) => { const n = await until('on phone: ' + re, () => { const f = has(re); if (!f) sh(`input swipe 360 ${800 - dy / 2} 360 ${800 + dy / 2} 300`); return f; }, 60000); sh(`input tap ${n.x} ${n.y}`); return n; };
const open = () => sh('am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n app.deskbridge/.MainActivity');

finish((async () => {
  // A minute of a 440 Hz tone, played by another app on the phone
  const n = 48000 * 60, wav = Buffer.alloc(44 + n * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(48000, 24); wav.writeUInt32LE(96000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) wav.writeInt16LE(Math.round(9000 * Math.sin(2 * Math.PI * 440 * i / 48000)), 44 + i * 2);
  fs.writeFileSync(path.join(dir, 'tone.wav'), wav);
  adb('push', path.join(dir, 'tone.wav'), '/sdcard/Music/tone.wav');
  sh('content call --method scan_file --uri content://media --arg /sdcard/Music/tone.wav');
  const row = sh('content query --uri content://media/external/audio/media --projection _id:_display_name').split('\n').reverse().find((l) => /tone\.wav/.test(l));
  sh('cmd statusbar collapse; am force-stop app.deskbridge; sleep 3; pm grant app.deskbridge android.permission.POST_NOTIFICATIONS; pm grant app.deskbridge android.permission.RECORD_AUDIO; logcat -b crash -c; cmd media_session volume --stream 3 --set 10');
  open();
  launch('host', 47810, 9331);
  const pc = await page(9331, 'app.html');
  await until('PC online', () => pc.run(`state.relayStatus==='online'`));
  const me = await pc.run('state');
  const paste = (p, where, text) => p.run(`(()=>{const d=new DataTransfer();d.setData('text',${JSON.stringify(text)});$('${where}').dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))})()`);

  await tap(/^Start sharing$/);
  await tap(/^start( now)?$/i);
  await until('ready', () => has(/^Ready/));
  await tap(/^Copy ID and password$/);
  await tap(/^Paste ID and password$/, 400);
  const l = nodes(), id = l.map((x) => x.text).find((t) => /^\d{9}$/.test(t)), pw = l.map((x) => x.text).filter((t) => /^[a-z2-9]{8}$/.test(t))[0];
  ok('phone: one copy, one paste fills both', !!id && !!pw, `${id} ${pw && 'password filled'}`);
  await paste(pc, 'target', `[10:41 pm] Me: DeskBridge\nID: ${id}\nPassword: ${pw}`);
  ok('PC: one paste fills both', (await pc.run(`$('target').value+$('targetPw').value`)) === id + pw);
  await pc.run(`$('connect').requestSubmit()`);
  const v = await page(9331, 'viewer.html');
  await tap(/^allow$/i);
  await until('video', () => v.run(`!video.hidden&&video.currentTime>0`));
  ok('connected without typing the password', true);
  ok('phone offers sound', await v.run('perms.audio&&!$("sound").disabled'));
  // Loudness that reached the PC, measured on the received track
  await v.run(`(()=>{const c=window.ac=new AudioContext(),a=window.an=c.createAnalyser();a.fftSize=8192;c.createMediaStreamSource(new MediaStream(video.srcObject.getAudioTracks())).connect(a)})()`);
  const heard = () => v.run(`(()=>{const f=new Float32Array(an.frequencyBinCount);an.getFloatFrequencyData(f);let m=0;for(let i=2;i<f.length;i++)if(f[i]>f[m]||m===0)m=i;return {hz:Math.round(m*ac.sampleRate/an.fftSize),db:Math.round(f[m])}})()`);
  await sleep(1500);
  const quiet = await heard();
  sh(`am start -a android.intent.action.VIEW -t audio/x-wav -d content://media/external/audio/media/${row.match(/_id=(\d+)/)[1]}`);
  await sleep(7000);
  shot('a1-tone.png');
  const loud = await heard();
  // Unmuted but almost silent, because Chromium does not decode for a muted player.
  await v.run('video.volume=0.01;video.muted=false');
  const sound = () => v.run(`pc.getStats().then(s=>{for(const r of s.values())if(r.type==='inbound-rtp'&&r.kind==='audio')return {d:r.jitterBufferDelay,n:r.jitterBufferEmittedCount,hidden:r.concealedSamples,all:r.totalSamplesReceived}})`);
  await sleep(4000);
  const s1 = await sound(); await sleep(8000); const s2 = await sound();
  console.log('      sound waits', Math.round(1000 * (s2.d - s1.d) / (s2.n - s1.n)), 'ms, gaps filled', (100 * (s2.hidden - s1.hidden) / (s2.all - s1.all)).toFixed(1) + '%');
  ok('PC hears the phone', Math.abs(loud.hz - 440) < 15 && loud.db > -60, `silence ${quiet.db} dB, then ${loud.hz} Hz at ${loud.db} dB`);
  ok('microphone never opened', !/app\.deskbridge/.test(sh('dumpsys audio | grep -iE "src:MIC" || true')), sh('dumpsys audio | grep -iE "rec .*deskbridge|pack:app.deskbridge" | tail -2 || true').trim().slice(0, 160));
  const st = await v.run(`pc.getStats().then(s=>{const c={};for(const r of s.values())c[r.id]=r;for(const r of s.values())if(r.type==='inbound-rtp'&&r.kind==='video')return {codec:c[r.codecId]?.mimeType,fps:r.framesPerSecond,w:r.frameWidth}})`);
  console.log('      phone video', JSON.stringify(st));
  await v.run(`$('end').click()`);
  sh('am force-stop org.chromium.webview_shell; input keyevent KEYCODE_MEDIA_STOP');

  /* PC to phone */
  open();
  await tap(/^Stop sharing$/);
  await until('stopped', () => has(/^Start sharing$/));
  for (let i = 0; i < 3; i++) sh('input swipe 360 500 360 1200 300');
  const f = await until('ID field', () => has(/^(ID or IP address|\d{9})$/));
  sh(`input tap ${f.x} ${f.y}; input keyevent KEYCODE_MOVE_END; input keyevent ${'KEYCODE_DEL '.repeat(12)}; input text ${me.id}`);
  const p = await until('password field', () => has(/^(Password shown.*|[a-z2-9]{8})$/));
  sh(`input tap ${p.x} ${p.y}; input keyevent KEYCODE_MOVE_END; input keyevent ${'KEYCODE_DEL '.repeat(12)}; input text ${me.password}; input keyevent KEYCODE_BACK`);
  await tap(/^Connect$/);
  await until('prompt', () => pc.run(`$('ask').open`), 40000);
  await pc.run(`$('allow').click()`);
  await until('session', () => pc.run('state.sessions.length===1'));
  await until('toolbar', () => has(/^Full screen$/));
  ok('phone has sound on by default', !!(await until('mute', () => { const m = has(/^Mute sound$/); if (!m) sh('input swipe 600 100 200 100 300'); return m; })));
  await sleep(2000);
  const host = () => pc.run(`(async()=>{for(const l of links.values()){const o={audioTracks:l.stream.getAudioTracks().length,own:l.stream.getAudioTracks()[0]?.getSettings().restrictOwnAudio};for(const r of (await l.pc.getStats()).values()){if(r.type==='outbound-rtp'&&r.kind==='audio')o.audioPackets=r.packetsSent;if(r.type==='outbound-rtp'&&r.kind==='video')o.encoder=r.encoderImplementation;}return o}})()`);
  const h = await host();
  ok('PC sends its sound', h.audioPackets > 50, JSON.stringify(h));
  const uid = sh('pm list packages -U app.deskbridge').match(/uid:(\d+)/)[1], out = sh('dumpsys audio').split('\n'), mine = out.filter((x) => x.includes('new player') && x.includes('uid/pid:' + uid)).pop() || '', piid = (mine.match(/piid:(\d+)/) || [])[1];
  ok('phone plays it as media at full quality', /USAGE_MEDIA/.test(mine) && out.some((x) => x.includes('piid:' + piid + ' ') && x.includes('sampleRate=48000')));
  ok('no crashes', !adb('logcat', '-d', '-b', 'crash').toString().includes('app.deskbridge'));
})());
