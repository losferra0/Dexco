// Reads Xbox-compatible controllers through XInput in the main process, so the overlay button works
// while a game has focus (the renderer's Gamepad API only sees input while our window is focused).
// XInputGetStateEx (xinput1_4 ordinal 100) is the variant that also reports the Guide (Xbox) button.
const koffi = require('koffi');
const btPads = require('./btPads');

const B = {
  up: 0x1, down: 0x2, left: 0x4, right: 0x8, start: 0x10, back: 0x20,
  lb: 0x100, rb: 0x200, guide: 0x400, a: 0x1000, b: 0x2000, x: 0x4000, y: 0x8000,
};
const NAV = { up: 'up', down: 'down', left: 'left', right: 'right', a: 'ok', b: 'back', lb: 'prevTab', rb: 'nextTab' };
const REPEAT = new Set(['up', 'down', 'left', 'right']);
const DEAD = 16000, DELAY = 350, RATE = 90;

function load() {
  try {
    const k32 = koffi.load('kernel32.dll');
    const LoadLibraryW = k32.func('void* __stdcall LoadLibraryW(const char16_t *name)');
    const GetProcAddress = k32.func('void* __stdcall GetProcAddress(void* h, intptr_t ord)');
    const State = koffi.struct('XINPUT_STATE_EX', {
      packet: 'uint32', buttons: 'uint16', lt: 'uint8', rt: 'uint8', lx: 'int16', ly: 'int16', rx: 'int16', ry: 'int16',
    });
    const proto = koffi.proto('uint32 __stdcall XInputGetStateEx(uint32 user, _Out_ XINPUT_STATE_EX *state)');
    const h = LoadLibraryW('xinput1_4.dll');
    const fn = h && GetProcAddress(h, 100);
    return fn ? koffi.decode(fn, proto) : null;
  } catch (e) {
    console.error('XInput unavailable', e.message);
    return null;
  }
}

// Waits until no pad button is pressed (at most `max` ms), so the press that closes a menu isn't read by the game too.
let anyDown = false;
async function released(max = 1500) {
  for (const t0 = Date.now(); anyDown && Date.now() - t0 < max;) await new Promise((r) => setTimeout(r, 20));
}

// Calls onChange(connected) when a pad appears or the last one goes away. What is there on the first call is not
// a change. A wireless pad can drop out for a moment: gone counts only after `off` ms.
// .slept(): the PC went to sleep. A pad that was there counts as new if it is there again afterwards.
function presence(onChange, { on = 300, off = 1500 } = {}) {
  let state, last, since;
  const feed = (connected, now) => {
    if (connected !== last) { last = connected; since = now; }
    if (state === undefined) state = connected;
    else if (connected !== state && now - since >= (connected ? on : off)) { state = connected; onChange(state); }
  };
  feed.slept = () => { if (state) state = null; last = undefined; };
  return feed;
}

// onToggle(): Guide pressed, or View+Menu together (for when Game Bar / Steam keep the Guide button).
// onNav(action): menu navigation, only while wantNav() is true (the overlay is open).
// onPresence(connected): see presence(). Returns { slept }, also there.
function start({ onToggle, onNav, wantNav, onPresence }) {
  const getState = load() || (() => 1); // no XInput: no pad there, Bluetooth ones still count
  const prev = [0, 0, 0, 0];
  const empty = [0, 0, 0, 0]; // slots with no pad, next look: asking Windows for them is slow, not at every frame
  const held = {}; // action -> next repeat time
  const present = presence(onPresence);
  let bt = false, btNext = 0;
  setInterval(() => {
    const now = Date.now();
    const down = new Set();
    anyDown = false;
    let connected = false;
    for (let i = 0; i < 4; i++) {
      const s = {};
      if (now < empty[i]) continue;
      if (getState(i, s) !== 0) { prev[i] = 0; empty[i] = now + 500; continue; }
      connected = true;
      const pressed = s.buttons & ~prev[i];
      prev[i] = s.buttons;
      if (s.buttons) anyDown = true;
      const combo = B.start | B.back;
      if (pressed & B.guide || ((s.buttons & combo) === combo && pressed & combo)) onToggle();
      for (const [k, a] of Object.entries(NAV)) if (s.buttons & B[k]) down.add(a);
      if (Math.abs(s.lx) > DEAD && Math.abs(s.lx) >= Math.abs(s.ly)) down.add(s.lx < 0 ? 'left' : 'right');
      else if (Math.abs(s.ly) > DEAD) down.add(s.ly > 0 ? 'up' : 'down'); // XInput Y axis points up
    }
    if (now >= btNext) { btNext = now + 500; bt = btPads.connected(); }
    present(connected || bt, now);
    if (!wantNav()) { for (const a of Object.keys(held)) delete held[a]; return; }
    for (const a of Object.keys(held)) if (!down.has(a)) delete held[a];
    for (const a of down) {
      if (!(a in held)) { held[a] = REPEAT.has(a) ? now + DELAY : 0; onNav(a); }
      else if (held[a] && now >= held[a]) { held[a] = now + RATE; onNav(a); }
    }
  }, 16);
  return { slept: present.slept };
}

module.exports = { start, released, presence };
