// Shared by both windows: ICE settings and file transfer over a data channel.
const ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }], bundlePolicy: 'max-bundle' };
const CHUNK = 64 * 1024;

function iceDone(pc) {
  return new Promise((resolve) => {
    if (pc.iceGatheringState === 'complete') return resolve();
    const timer = setTimeout(resolve, 2500);
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState === 'complete') { clearTimeout(timer); resolve(); }
    });
  });
}

// `status(text)` reports progress in either direction.
function fileLink(dc, { sid, status }) {
  dc.binaryType = 'arraybuffer';
  dc.bufferedAmountLowThreshold = 1024 * 1024;
  let incoming = null, chain = Promise.resolve(), sending = Promise.resolve();
  const percent = (a, b) => (b ? Math.floor((a / b) * 100) : 100) + '%';

  async function receive(data) {
    if (typeof data !== 'string') {
      if (!incoming) return;
      await api.call('file:write', { key: incoming.key, data: new Uint8Array(data) });
      incoming.got += data.byteLength;
      return status(`Receiving ${incoming.name}: ${percent(incoming.got, incoming.size)}`);
    }
    const m = JSON.parse(data);
    if (m.t === 'start') {
      const key = await api.call('file:receive', { sid, name: m.name, size: m.size });
      incoming = { key, name: String(m.name), size: m.size, got: 0 };
    } else if (m.t === 'end' && incoming) {
      const { key } = incoming;
      incoming = null;
      status(`Saved ${await api.call('file:finish', { key, ok: true })} in Downloads\\DeskBridge`);
    } else if (m.t === 'failed') status(`The other side could not save the file: ${m.error}`);
  }
  dc.addEventListener('message', (e) => {
    chain = chain.then(() => receive(e.data)).catch((err) => {
      incoming = null;
      const error = err.message.replace(/^.*Error: /, '');
      status('File not received: ' + error);
      if (dc.readyState === 'open') dc.send(JSON.stringify({ t: 'failed', error }));
    });
  });
  dc.addEventListener('close', () => {
    chain.then(() => { if (incoming) api.call('file:finish', { key: incoming.key, ok: false }); incoming = null; });
  });

  async function sendOne(file) {
    dc.send(JSON.stringify({ t: 'start', name: file.name, size: file.size }));
    for (let at = 0; at < file.size; at += CHUNK) {
      if (dc.bufferedAmount > 8 * 1024 * 1024) {
        await new Promise((r) => {
          dc.addEventListener('bufferedamountlow', r, { once: true });
          dc.addEventListener('close', r, { once: true });
        });
      }
      if (dc.readyState !== 'open') throw new Error('disconnected');
      dc.send(await file.slice(at, at + CHUNK).arrayBuffer());
      status(`Sending ${file.name}: ${percent(at, file.size)}`);
    }
    dc.send(JSON.stringify({ t: 'end' }));
    status(`Sent ${file.name}`);
  }
  return {
    send(files) {
      for (const f of files) sending = sending.then(() => sendOne(f)).catch((e) => status(`${f.name} was not sent: ${e.message}`));
      return sending;
    },
  };
}
