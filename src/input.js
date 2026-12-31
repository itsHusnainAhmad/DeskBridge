// Mouse and keyboard injection through the Windows SendInput API.
const INPUT_SIZE = 40;

// KeyboardEvent.code -> PS/2 set 1 scan code. 0xE0xx marks an extended key.
const SCAN = {
  Escape: 0x01, Minus: 0x0c, Equal: 0x0d, Backspace: 0x0e, Tab: 0x0f, BracketLeft: 0x1a, BracketRight: 0x1b,
  Enter: 0x1c, ControlLeft: 0x1d, Semicolon: 0x27, Quote: 0x28, Backquote: 0x29, ShiftLeft: 0x2a, Backslash: 0x2b,
  Comma: 0x33, Period: 0x34, Slash: 0x35, ShiftRight: 0x36, NumpadMultiply: 0x37, AltLeft: 0x38, Space: 0x39,
  CapsLock: 0x3a, NumLock: 0xe045, ScrollLock: 0x46, Numpad7: 0x47, Numpad8: 0x48, Numpad9: 0x49, NumpadSubtract: 0x4a,
  Numpad4: 0x4b, Numpad5: 0x4c, Numpad6: 0x4d, NumpadAdd: 0x4e, Numpad1: 0x4f, Numpad2: 0x50, Numpad3: 0x51,
  Numpad0: 0x52, NumpadDecimal: 0x53, IntlBackslash: 0x56, F11: 0x57, F12: 0x58,
  NumpadEnter: 0xe01c, ControlRight: 0xe01d, NumpadDivide: 0xe035, PrintScreen: 0xe037, AltRight: 0xe038,
  Home: 0xe047, ArrowUp: 0xe048, PageUp: 0xe049, ArrowLeft: 0xe04b, ArrowRight: 0xe04d, End: 0xe04f,
  ArrowDown: 0xe050, PageDown: 0xe051, Insert: 0xe052, Delete: 0xe053, MetaLeft: 0xe05b, MetaRight: 0xe05c, ContextMenu: 0xe05d,
};
[...'1234567890'].forEach((c, i) => { SCAN['Digit' + c] = 0x02 + i; });
[...'QWERTYUIOP'].forEach((c, i) => { SCAN['Key' + c] = 0x10 + i; });
[...'ASDFGHJKL'].forEach((c, i) => { SCAN['Key' + c] = 0x1e + i; });
[...'ZXCVBNM'].forEach((c, i) => { SCAN['Key' + c] = 0x2c + i; });
for (let i = 1; i <= 10; i++) SCAN['F' + i] = 0x3a + i;

const BUTTONS = [[0x0002, 0x0004], [0x0020, 0x0040], [0x0008, 0x0010]]; // left, middle, right

function mouse(flags, dx = 0, dy = 0, data = 0) {
  const b = Buffer.alloc(INPUT_SIZE);
  b.writeInt32LE(dx, 8); b.writeInt32LE(dy, 12); b.writeInt32LE(data, 16); b.writeUInt32LE(flags, 20);
  return b;
}
function key(scan, flags) {
  const b = Buffer.alloc(INPUT_SIZE);
  b.writeUInt32LE(1, 0); b.writeUInt16LE(scan & 0xffff, 10); b.writeUInt32LE(flags, 12);
  return b;
}

// Position 0..1 inside one monitor -> 0..65535 across the whole virtual desktop.
function toAbsolute(x, y, rect, desk) {
  const clamp = (v) => Math.min(1, Math.max(0, v));
  const px = rect.x + clamp(x) * (rect.width - 1), py = rect.y + clamp(y) * (rect.height - 1);
  return [Math.round(((px - desk.x) * 65535) / (desk.width - 1)), Math.round(((py - desk.y) * 65535) / (desk.height - 1))];
}

function createInput() {
  const user32 = require('koffi').load('user32.dll');
  const SendInput = user32.func('unsigned int __stdcall SendInput(unsigned int n, const uint8_t *inputs, int size)');
  const Metric = user32.func('int __stdcall GetSystemMetrics(int i)');
  const send = (...list) => SendInput(list.length, Buffer.concat(list), INPUT_SIZE);
  const desk = () => ({ x: Metric(76), y: Metric(77), width: Metric(78), height: Metric(79) });

  // One per session, so everything still held is released when it ends.
  return function session() {
    const keys = new Set(), buttons = new Set();
    const api = {
      move(x, y, rect) { send(mouse(0xc001, ...toAbsolute(x, y, rect, desk()))); },
      button(b, down) {
        if (!BUTTONS[b]) return;
        if (down) buttons.add(b); else buttons.delete(b);
        send(mouse(BUTTONS[b][down ? 0 : 1]));
      },
      wheel(dx, dy) {
        const c = (v) => Math.round(Math.max(-1200, Math.min(1200, v)));
        if (dy) send(mouse(0x0800, 0, 0, -c(dy)));
        if (dx) send(mouse(0x1000, 0, 0, c(dx)));
      },
      key(code, down) {
        const s = Object.hasOwn(SCAN, code) ? SCAN[code] : 0;
        if (!s) return;
        if (down) keys.add(code); else keys.delete(code);
        send(key(s & 0xff, 0x0008 | (s > 0xff ? 0x0001 : 0) | (down ? 0 : 0x0002)));
      },
      text(s) {
        const list = [];
        for (let i = 0; i < s.length; i++) { const u = s.charCodeAt(i); list.push(key(u, 0x0004), key(u, 0x0006)); }
        if (list.length) send(...list);
      },
      releaseAll() {
        for (const c of [...keys]) api.key(c, false);
        for (const b of [...buttons]) api.button(b, false);
      },
    };
    return api;
  };
}
module.exports = { createInput, toAbsolute, SCAN };
