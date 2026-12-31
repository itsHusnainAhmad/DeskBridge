const $ = (id) => document.getElementById(id);
const PERMS = { control: 'Use mouse and keyboard', clipboard: 'Share clipboard', files: 'Transfer files', audio: 'Hear sound' };
const links = new Map(); // sid -> { pc, ctl, files, stream }
let state;

function checks(perms, sid) {
  const box = document.createElement('div');
  box.className = 'checks';
  for (const [name, text] of Object.entries(PERMS)) {
    const label = document.createElement('label'), input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = perms[name];
    input.onchange = () => api.call('perm', { sid, name, on: input.checked });
    label.append(input, text);
    box.append(label);
  }
  return box;
}
function render(s) {
  state = s;
  $('id').textContent = s.id.replace(/(...)(?=.)/g, '$1 ');
  $('password').textContent = s.password;
  $('address').textContent = s.addresses.length ? 'Same Wi-Fi address: ' + s.addresses.join(', ') : 'Not connected to a network';
  $('problem').textContent = s.serverError ? 'Others cannot connect: ' + s.serverError : '';
  $('recent').replaceChildren(...s.recent.map((r) => {
    const b = document.createElement('button');
    b.className = 'quiet';
    b.textContent = r;
    b.onclick = () => connect(r);
    return b;
  }));
  $('perms').replaceChildren(checks(s.perms, null));
  $('sessions').replaceChildren(...s.sessions.map((x) => {
    const box = document.createElement('div'), row = document.createElement('div'), name = document.createElement('strong'), end = document.createElement('button');
    box.className = 'session';
    row.className = 'row';
    name.textContent = x.name;
    end.textContent = 'Disconnect';
    end.onclick = () => api.call('session:end', x.sid);
    row.append(name, end);
    box.append(row, checks(x.perms, x.sid));
    return box;
  }));
  if (!s.sessions.length) $('sessions').innerHTML = '<p class="hint">Nobody is connected.</p>';
  $('chat').hidden = !s.sessions.length;
  $('back').hidden = !s.viewing;
  $('back').textContent = 'Return to ' + s.viewing;
  const extra = s.displays.filter((d) => d.virtual);
  $('second').textContent = extra.length
    ? `Ready: ${extra.map((d) => `${d.label} (${d.width} x ${d.height})`).join(', ')}. Connect from the other device and choose this screen.`
    : 'No virtual screen found. Install the free Virtual Display Driver, then connect from the other device and choose the new screen.';
  $('unattendedState').textContent = s.unattended ? 'On' : 'Off';
  $('relayState').textContent = { off: 'Off', connecting: 'Connecting', online: 'Online', offline: 'Relay not reachable, trying again', error: 'The relay refused this address or ID' }[s.relayStatus];
  if (document.activeElement !== $('relayUrl')) $('relayUrl').value = s.relayUrl;
}
api.on('state', render);
api.call('state').then(render);

async function connect(target, password) {
  $('connectError').textContent = '';
  const button = $('go');
  button.disabled = true;
  button.textContent = 'Searching';
  $('connectError').textContent = (await api.call('connect', { target, password })) || '';
  $('targetPw').value = '';
  button.disabled = false;
  button.textContent = 'Connect';
}
$('connect').onsubmit = (e) => { e.preventDefault(); if ($('target').value.trim()) connect($('target').value, $('targetPw').value.trim()); };
// Pasting a whole invitation fills both boxes, wherever it is pasted.
document.addEventListener('paste', (e) => {
  const both = Invite.parse(e.clipboardData.getData('text'));
  if (!both || e.target.id === 'chatText') return;
  e.preventDefault();
  $('target').value = both.id;
  $('targetPw').value = both.password;
  $('go').focus();
});
const copy = (id, value) => { $(id).onclick = () => api.call('clip:write', value()); };
copy('id', () => state.id);
copy('password', () => state.password);
$('copyBoth').onclick = async () => {
  await api.call('clip:write', Invite.make(state.id, state.password));
  $('copyBoth').textContent = 'Copied';
  setTimeout(() => { $('copyBoth').textContent = 'Copy ID and password'; }, 1500);
};
$('back').onclick = () => api.call('viewer:show');
$('site').onclick = () => api.call('site');
$('renew').onclick = () => api.call('password:new');
$('unattended').onsubmit = async (e) => {
  e.preventDefault();
  const error = $('unattendedPw').value ? await api.call('password:unattended', $('unattendedPw').value) : 'Enter a password';
  if (error) $('unattendedState').textContent = error; else $('unattendedPw').value = '';
};
$('unattendedOff').onclick = () => api.call('password:unattended', '');
$('relay').onsubmit = async (e) => {
  e.preventDefault();
  const error = await api.call('relay', $('relayUrl').value.trim());
  if (error) $('relayState').textContent = error;
};

/* permission prompt */
const queue = [];
function nextAsk() {
  if ($('ask').open || !queue.length) return;
  $('askName').textContent = `Allow ${queue[0].name} to connect?`;
  $('ask').showModal();
  $('deny').focus();
}
function dropAsk(sid) {
  const i = queue.findIndex((q) => q.sid === sid);
  if (i < 0) return;
  queue.splice(i, 1);
  if (i === 0) $('ask').close();
  nextAsk();
}
const reply = (yes) => { if (queue[0]) api.call('ask:reply', { sid: queue[0].sid, yes }); };
api.on('ask', (q) => { queue.push(q); nextAsk(); });
api.on('ask:done', dropAsk);
$('allow').onclick = () => reply(true);
$('deny').onclick = () => reply(false);
$('ask').oncancel = (e) => { e.preventDefault(); reply(false); };

/* sharing this screen */
let capturing = Promise.resolve();
function capture(displayId, audio) {
  const run = capturing.then(async () => {
    await api.call('capture', displayId);
    try {
      return await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30, max: 30 } }, audio: audio && { restrictOwnAudio: true } }); // our own sound would echo
    } finally { await api.call('capture', null); }
  });
  capturing = run.catch(() => {});
  return run;
}
async function tune(sender, mode) {
  sender.track.contentHint = mode === 'sharp' ? 'detail' : 'motion';
  const p = sender.getParameters();
  if (!p.encodings?.length) return;
  p.encodings[0].maxBitrate = mode === 'sharp' ? 20e6 : 8e6;
  p.degradationPreference = mode === 'sharp' ? 'maintain-resolution' : 'maintain-framerate';
  await sender.setParameters(p);
}
api.on('host:start', async ({ sid, sdp, displayId, audio }) => {
  try {
    const stream = await capture(displayId, audio).catch((e) => { if (audio) return capture(displayId, false); throw e; });
    const pc = new RTCPeerConnection(ICE);
    const link = { pc, stream, mode: 'sharp' };
    links.set(sid, link);
    pc.ondatachannel = ({ channel }) => {
      if (channel.label === 'file') { link.files = fileLink(channel, { sid, status: (t) => { $('fileStatus').textContent = t; } }); return; }
      if (channel.label === 'ctl') link.ctl = channel;
      channel.onmessage = (e) => {
        let m;
        try { m = JSON.parse(e.data); } catch { return; }
        if (m.t === 'quality') { link.mode = m.mode === 'smooth' ? 'smooth' : 'sharp'; tune(link.video, link.mode); } else api.ctl({ sid, m });
      };
      if (channel.label === 'ctl') channel.onclose = () => api.call('session:end', sid);
    };
    pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) api.call('session:end', sid); };
    // Phones ask for constrained baseline H.264, which Windows graphics chips refuse, so it would fall to the slow
    // software encoder. Plain baseline is the same video to a phone's decoder and does use the chip.
    const phone = /=42e01f/i.test(sdp) && !/=42001f/i.test(sdp);
    await pc.setRemoteDescription({ type: 'offer', sdp: phone ? sdp.replace(/=42e01f/gi, '=42001f') : sdp });
    for (const track of stream.getTracks()) {
      const sender = pc.addTrack(track, stream);
      if (track.kind === 'video') link.video = sender;
    }
    await pc.setLocalDescription();
    await iceDone(pc);
    await tune(link.video, 'sharp').catch(() => {});
    await api.call('host:reply', { sid, sdp: phone ? pc.localDescription.sdp.replace(/=42001f/gi, '=42e01f') : pc.localDescription.sdp });
    setTimeout(() => { if (pc.connectionState !== 'connected') api.call('session:end', sid); }, 30000);
  } catch (e) {
    api.call('host:reply', { sid, error: e.message });
  }
});
api.on('host:stop', ({ sid }) => {
  const link = links.get(sid);
  if (!link) return;
  links.delete(sid);
  link.stream.getTracks().forEach((t) => t.stop());
  link.pc.close();
});
api.on('host:send', ({ sid, m }) => { const c = links.get(sid)?.ctl; if (c?.readyState === 'open') c.send(JSON.stringify(m)); });
api.on('host:display', async ({ sid, displayId }) => {
  const link = links.get(sid);
  if (!link) return;
  const next = (await capture(displayId, false)).getVideoTracks()[0];
  const old = link.video.track;
  await link.video.replaceTrack(next);
  link.stream.removeTrack(old);
  link.stream.addTrack(next);
  old.stop();
  tune(link.video, link.mode);
});
api.on('host:audio', ({ sid, on }) => links.get(sid)?.stream.getAudioTracks().forEach((t) => { t.enabled = on; }));

/* chat and files */
function log(who, text) {
  const p = document.createElement('div'), b = document.createElement('strong');
  b.textContent = who + ': ';
  p.append(b, text);
  $('log').append(p);
  $('log').scrollTop = 1e9;
}
api.on('chat', ({ name, s }) => log(name, s));
$('chatForm').onsubmit = (e) => {
  e.preventDefault();
  const s = $('chatText').value.trim();
  if (!s) return;
  for (const l of links.values()) if (l.ctl?.readyState === 'open') l.ctl.send(JSON.stringify({ t: 'chat', s }));
  log('You', s);
  $('chatText').value = '';
};
$('sendFile').onclick = () => $('file').click();
$('file').onchange = () => { for (const l of links.values()) l.files?.send([...$('file').files]); $('file').value = ''; };
