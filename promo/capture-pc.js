// The Windows screens again, without needing a phone: node promo/capture-pc.js <scratch folder>
const fs = require('fs'), path = require('path');
const { launch, page, until, sleep, finish } = require('../test/harness');
const OUT = path.join(__dirname, 'shots');
finish((async () => {
  launch('filmpc', 47810, 9331);
  const pc = await page(9331, 'app.html');
  await until('online', () => pc.run(`state.relayStatus==='online'`));
  const size = (p) => p.cmd('Emulation.setDeviceMetricsOverride', { width: 1120, height: 700, deviceScaleFactor: 2, mobile: false });
  await size(pc);
  const snap = async (p, n) => { await sleep(350); fs.writeFileSync(path.join(OUT, n), Buffer.from((await p.cmd('Page.captureScreenshot')).result.data, 'base64')); console.log('shot', n); };
  const show = (extra = '{}') => pc.run(`void render({...state,id:'620743519',password:'7heaxqa3',addresses:['192.168.1.20'],recent:[],viewing:null,...(${extra})})`);
  await show(); await snap(pc, 'pc-home.png');
  console.log(await pc.run(`JSON.stringify(['copyBoth'].map(i=>{const r=$(i).getBoundingClientRect();return [i,r.x+r.width/2,r.y+r.height/2]}))`));
  await pc.run(`void($('copyBoth').textContent='Copied')`); await snap(pc, 'pc-copied.png');
  await pc.run(`void($('copyBoth').textContent='Copy ID and password')`);
  await pc.run(`queue.push({sid:'demo',name:'Pixel phone'});nextAsk()`); await pc.run(`$('allow').blur()`); await snap(pc, 'pc-ask.png');
  await pc.run(`dropAsk('demo')`);
  await show(`{sessions:['Pixel phone','Studio PC','Sara\\'s tablet'].map((name,i)=>({sid:'d'+i,name,perms:{control:i<2,clipboard:true,files:true,audio:i!==1}}))}`); await snap(pc, 'pc-three.png');
  await show(`{sessions:[{sid:'d',name:'Pixel phone',perms:{control:true,clipboard:true,files:true,audio:true}}]}`);
  await pc.run(`log('Pixel phone','Can you send me chapter 4?');log('You','Sending it now');$('fileStatus').textContent='Sent Thesis chapter 4.docx'`); await snap(pc, 'pc-chat.png');
  await pc.run(`api.call('connect',{target:'127.0.0.1:47810'})`);
  const v = await page(9331, 'viewer.html');
  await until('viewer', () => v.run(`typeof onMessage==='function'`)); await size(v);
  await v.run(`$('login').hidden=true;$('bar').hidden=false;video.hidden=false;mute(false);onMessage({t:'info',platform:'android',current:0,displays:[{id:0,label:'Phone screen',width:720,height:1440}],perms:{control:true,clipboard:true,files:true,audio:true}})`);
  await snap(v, 'pc-viewer.png');
})());
