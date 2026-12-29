'use strict';
// Whether the PC's screen is off (or the PC asleep), and turning it back on.
const koffi = require('koffi');

const DISPLAY_STATE = Buffer.from('5695e66f4a70a0478f24c28d936fda47', 'hex'); // GUID_CONSOLE_DISPLAY_STATE
const RECENT = 15000; // the PC may light the screen before the pad that woke it shows up
const WARM = 4000; // shortcut: a guess at how long a monitor takes to show a picture, make it a setting if it is wrong for some

// off(), on(): the screen's state changed. dark(): off, or only just back on. warmup(): ms until the monitor shows a picture.
function tracker(now = Date.now) {
  let off = false, lit = -Infinity;
  return {
    off: () => { off = true; },
    on: () => { if (off) lit = now(); off = false; },
    dark: () => off || now() - lit < RECENT,
    warmup: () => (off ? WARM : Math.max(0, lit + WARM - now())),
  };
}

const screen = tracker();
let user32 = null;

// Windows reports the screen's state to the window, at once and then at every change.
function watch(win, powerMonitor) {
  powerMonitor.on('suspend', screen.off);
  powerMonitor.on('resume', screen.on);
  try {
    user32 = koffi.load('user32.dll');
    win.hookWindowMessage(0x218, (wParam, lParam) => { // WM_POWERBROADCAST
      if (wParam.readUInt32LE(0) !== 0x8013) return; // PBT_POWERSETTINGCHANGE
      const s = Buffer.from(koffi.decode(koffi.decode(lParam, 'void *'), koffi.array('uint8', 24))); // POWERBROADCAST_SETTING: GUID, size, value
      if (!s.subarray(0, 16).equals(DISPLAY_STATE)) return;
      if (s.readUInt32LE(20) === 0) screen.off(); else screen.on(); // 0 off, 1 on, 2 dimmed
    });
    const h = win.getNativeWindowHandle().readBigUInt64LE(0);
    if (!user32.func('void* __stdcall RegisterPowerSettingNotification(intptr_t h, const uint8_t *guid, uint32 flags)')(h, DISPLAY_STATE, 0)) console.error('[display] stato dello schermo non disponibile');
  } catch (e) { console.error('[display]', e.message); }
}

// Only input lights a screen that is off: the pointer moves by one pixel and back.
function light() {
  try {
    const move = user32.func('void __stdcall mouse_event(uint32 flags, int32 dx, int32 dy, uint32 data, uintptr_t extra)');
    move(1, 1, 0, 0, 0); move(1, -1, 0, 0, 0);
  } catch (e) { console.error('[display]', e.message); }
}

module.exports = { watch, light, dark: screen.dark, warmup: screen.warmup, tracker };
