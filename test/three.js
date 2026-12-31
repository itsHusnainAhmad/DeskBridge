// Three people watch one PC at the same time. Usage: node test/three.js <scratch folder>
const { launch, page, until, sleep, ok, finish } = require('./harness');
finish((async () => {
  launch('host', 47810, 9331);
  for (let i = 0; i < 3; i++) launch('guest' + i, 47811 + i, 9332 + i);
  const host = await page(9331, 'app.html');
  const hs = await until('host', () => host.run('state'));
  const viewers = [];
  for (let i = 0; i < 3; i++) {
    const guest = await page(9332 + i, 'app.html');
    await until('guest', () => guest.run('state'));
    const err = await guest.run(`api.call('connect', '${hs.id}')`);
    if (err) throw new Error(err);
    const v = await page(9332 + i, 'viewer.html');
    await until('viewer scripts', () => v.run(`document.readyState==='complete' && typeof onMessage==='function'`));
    await v.run(`$('password').value='${hs.password}';$('login').requestSubmit()`);
    await until('prompt', () => host.run(`$('ask').open`));
    await host.run(`$('allow').click()`);
    await until('video ' + (i + 1), () => v.run(`!video.hidden && video.videoWidth>0 && video.currentTime>0`));
    viewers.push(v);
    console.log('viewer', i + 1, 'connected');
  }
  ok('three people connected', (await host.run('state.sessions.length')) === 3);
  const frames = () => Promise.all(viewers.map((v) => v.run(`pc.getStats().then(s=>{for(const r of s.values())if(r.type==='inbound-rtp'&&r.kind==='video')return {n:r.framesDecoded,b:r.bytesReceived,w:r.frameWidth}})`)));
  await sleep(3000);
  const a = await frames();
  await sleep(6000);
  const b = await frames();
  const fps = b.map((x, i) => Math.round((x.n - a[i].n) / 6));
  ok('all three get live video', fps.every((f) => f >= 5), `fps ${fps.join(', ')}  Mbit/s ${b.map((x, i) => ((x.b - a[i].b) * 8 / 6e6).toFixed(1)).join(', ')}  width ${b.map((x) => x.w)}`);
  console.log('      encoder', await host.run(`Promise.all([...links.values()].map(async l=>{for(const r of (await l.pc.getStats()).values())if(r.type==='outbound-rtp'&&r.kind==='video')return r.encoderImplementation+' '+r.framesPerSecond+'fps limited:'+r.qualityLimitationReason})).then(x=>x.join(' | '))`));
  await host.shot('5-three.png');
  await viewers[1].run(`$('end').click()`);
  await until('one leaves', () => host.run('state.sessions.length===2'));
  await sleep(500);
  ok('others stay when one leaves', (await viewers[0].run('live')) && (await viewers[2].run('live')));
})());
