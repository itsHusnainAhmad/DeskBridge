const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
const video = $('screen');
let pc, ws, ctl, move, files, live = false, perms = {}, lastClip = '', noteTimer, howto = '';
$('label').textContent = 'Connect to ' + q.get('label');

const send = (m) => { if (ctl?.readyState === 'open') ctl.send(JSON.stringify(m)); };
function note(text) { $('note').textContent = text; clearTimeout(noteTimer); noteTimer = setTimeout(() => { $('note').textContent = ''; }, 6000); }
function stop(message) {
  live = false;
  ws?.close(); pc?.close();
  ws = pc = ctl = move = files = null;
  video.srcObject = null;
  video.hidden = $('bar').hidden = true;
  $('chat').hidden = true;
  $('login').hidden = false;
  $('go').disabled = false;
  $('status').textContent = message;
}

$('login').onsubmit = async (e) => {
  e.preventDefault();
  const password = $('password').value.trim();
  if (!password) return;
  $('go').disabled = true;
  $('status').textContent = 'Connecting';
  const peer = pc = new RTCPeerConnection(ICE);
  ctl = peer.createDataChannel('ctl');
  move = peer.createDataChannel('move', { ordered: false, maxRetransmits: 0 });
  files = fileLink(peer.createDataChannel('file'), { status: note });
  const codecs = RTCRtpReceiver.getCapabilities('video').codecs, h264 = (c) => c.mimeType === 'video/H264';
  // Graphics chips encode H.264, which is many times faster than the processor.
  peer.addTransceiver('video', { direction: 'recvonly' }).setCodecPreferences([...codecs.filter(h264), ...codecs.filter((c) => !h264(c))]);
  peer.addTransceiver('audio', { direction: 'recvonly' });
  video.srcObject = new MediaStream();
  peer.ontrack = ({ track, receiver }) => { video.srcObject.addTrack(track); receiver.jitterBufferTarget = 0; }; // show it as soon as it arrives
  ctl.onopen = () => {
    live = true;
    $('login').hidden = true;
    $('password').value = '';
    video.hidden = $('bar').hidden = false;
    video.focus();
    ws?.close();
    send({ t: 'ready' });
  };
  ctl.onclose = () => { if (pc === peer) stop('Disconnected'); };
  ctl.onmessage = (ev) => onMessage(JSON.parse(ev.data));
  peer.onconnectionstatechange = () => { if (pc === peer && peer.connectionState === 'failed') stop('Connection lost'); };

  let offer, nonce, key, finished = false;
  const socket = ws = new WebSocket(q.get('ws'));
  socket.onmessage = async (ev) => {
    const m = JSON.parse(ev.data);
    if (m.t === 'challenge') {
      ({ nonce } = m);
      key = Auth.derive(password, m.salt);
      await peer.setLocalDescription();
      await iceDone(peer);
      offer = peer.localDescription.sdp;
      socket.send(JSON.stringify({ t: 'offer', sdp: offer, proof: Auth.viewerProof(key, nonce, offer), name: q.get('me') }));
    } else if (m.t === 'waiting') $('status').textContent = 'Waiting for them to allow you';
    else if (m.t === 'answer') {
      if (m.proof !== Auth.hostProof(key, nonce, offer, m.sdp)) return stop('Stopped: the other computer could not prove its identity');
      finished = true;
      $('status').textContent = 'Starting the screen';
      await peer.setRemoteDescription({ type: 'answer', sdp: unsync(m.sdp) });
    } else if (m.t === 'error') { finished = true; stop(m.error); }
  };
  socket.onclose = () => { if (!finished && pc === peer) stop('That computer did not answer. Check that DeskBridge is open there and allowed through Windows Firewall.'); };
};

// Sound and picture in one stream wait for each other. A remote screen should show at once, so sound gets its own.
const unsync = (sdp) => sdp.split(/(?=^m=)/m).map((s) => (s.startsWith('m=audio') ? s.replace(/(msid:)\S+/g, '$1sound') : s)).join('');

function onMessage(m) {
  if (m.t === 'info') {
    perms = m.perms;
    $('displays').replaceChildren(...m.displays.map((d) => new Option(`${d.virtual ? 'Second screen' : d.label} (${d.width} x ${d.height})`, d.id, false, d.id === m.current)));
    $('sendFile').disabled = !perms.files;
    $('sound').disabled = !perms.audio;
    const phone = m.platform === 'android';
    $('phone').hidden = !phone || !perms.control;
    $('viewonly').hidden = perms.control;
    howto = phone ? 'On the phone, open DeskBridge and follow "Let others control this phone". Until then you can watch, chat and send files.' : 'On the other PC, open DeskBridge and tick "Use mouse and keyboard".';
  }
  if (m.t === 'chat') { log('Them', m.s); $('chat').hidden = false; }
  if (m.t === 'clip') { lastClip = m.s; api.call('clip:write', m.s); }
}

/* mouse and keyboard */
function at(e) {
  const r = video.getBoundingClientRect(), k = Math.min(r.width / video.videoWidth, r.height / video.videoHeight);
  const w = video.videoWidth * k, h = video.videoHeight * k;
  const x = (e.clientX - r.left - (r.width - w) / 2) / w, y = (e.clientY - r.top - (r.height - h) / 2) / h;
  return { x, y, inside: x >= 0 && x <= 1 && y >= 0 && y <= 1 };
}
let pending = null;
video.onpointermove = (e) => {
  const p = at(e);
  if (!p.inside && !e.buttons) return;
  if (!pending) requestAnimationFrame(() => {
    if (move?.readyState === 'open') move.send(JSON.stringify({ t: 'mv', x: pending.x, y: pending.y }));
    pending = null;
  });
  pending = p;
};
// mousedown/up report every button; pointerdown only reports the first one held.
video.onpointerdown = (e) => video.setPointerCapture(e.pointerId);
video.onmousedown = (e) => { e.preventDefault(); const p = at(e); video.focus(); if (p.inside) send({ t: 'btn', b: e.button, d: true, x: p.x, y: p.y }); };
video.onmouseup = (e) => { const p = at(e); send({ t: 'btn', b: e.button, d: false, x: p.x, y: p.y }); };
video.oncontextmenu = (e) => e.preventDefault();
video.addEventListener('wheel', (e) => {
  e.preventDefault();
  const unit = e.deltaMode === 1 ? 40 : 1.2;
  send({ t: 'wh', dx: e.deltaX * unit, dy: e.deltaY * unit });
}, { passive: false });
video.onkeydown = (e) => { e.preventDefault(); send({ t: 'key', c: e.code, d: true }); };
video.onkeyup = (e) => { e.preventDefault(); send({ t: 'key', c: e.code, d: false }); };
video.onblur = () => send({ t: 'up' });
window.onblur = () => send({ t: 'up' });

/* toolbar */
$('viewonly').onclick = () => note(howto);
for (const b of $('phone').children) b.onclick = () => { for (const d of [true, false]) send({ t: 'key', c: b.dataset.key, d }); video.focus(); };
$('displays').onchange = () => { send({ t: 'display', id: Number($('displays').value) }); video.focus(); };
$('quality').onchange = () => { send({ t: 'quality', mode: $('quality').value }); video.focus(); };
function mute(on) { video.muted = on; $('sound').textContent = on ? 'Unmute sound' : 'Mute sound'; }
$('sound').onclick = () => mute(!video.muted);
mute(!!q.get('muted'));
$('sendFile').onclick = () => $('file').click();
$('file').onchange = () => { files?.send([...$('file').files]); $('file').value = ''; };
$('chatToggle').onclick = () => { $('chat').hidden = !$('chat').hidden; };
$('full').onclick = () => { api.call('fullscreen'); video.focus(); };
$('home').onclick = () => { send({ t: 'up' }); api.call('viewer:home'); };
$('end').onclick = () => { stop('Disconnected'); api.call('viewer:close'); };
$('leave').onclick = () => { stop(''); api.call('viewer:close'); };
document.ondragover = (e) => e.preventDefault();
document.ondrop = (e) => { e.preventDefault(); if (live && perms.files) files?.send([...e.dataTransfer.files]); };

function log(who, text) {
  const p = document.createElement('div'), b = document.createElement('strong');
  b.textContent = who + ': ';
  p.append(b, text);
  $('log').append(p);
  $('log').scrollTop = 1e9;
}
$('chatForm').onsubmit = (e) => {
  e.preventDefault();
  const s = $('chatText').value.trim();
  if (!s) return;
  send({ t: 'chat', s });
  log('You', s);
  $('chatText').value = '';
};
$('password').onpaste = (e) => {
  const both = Invite.parse(e.clipboardData.getData('text'));
  if (both) { e.preventDefault(); $('password').value = both.password; }
};
api.call('viewer:password').then((p) => { if (p) { $('password').value = p; $('login').requestSubmit(); } });
api.call('clip:read').then((s) => { lastClip = s; });
setInterval(async () => {
  if (!live || !perms.clipboard) return;
  const now = await api.call('clip:read');
  if (now && now !== lastClip && now.length < 200000) send({ t: 'clip', s: now });
  lastClip = now;
}, 800);
