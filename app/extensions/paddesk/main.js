// Desktop without the controller, an official feature (see features.js).
// Pad put on its dock (it disconnects): Dexco leaves the screen to the Windows desktop. Picked up again: Dexco
// comes back. Both ways it fades, like any window over the desktop; with the screen off or the PC asleep it lights
// the screen and opens with the page's animation instead. A game being played is left alone both ways: the battery
// may have died, or the player moved to the mouse.
const { powerMonitor } = require('electron');

let ctx = null, deskTimer = null, fadeTimer = null;
let atUnlock = null; // the pad came back on the lock screen: { dark }, shown once unlocked
let locked = false;

const playing = () => { const g = ctx.playing(); return !!g && !g.away; };
function clear() { clearTimeout(deskTimer); clearInterval(fadeTimer); }
function fade(to, ms, done) {
  clearInterval(fadeTimer);
  const from = ctx.window().getOpacity(), t0 = Date.now();
  fadeTimer = setInterval(() => {
    const win = ctx.window(), k = Math.min(1, (Date.now() - t0) / ms);
    win?.setOpacity(from + (to - from) * k * k * (3 - 2 * k));
    if (k === 1 || !win) { clearInterval(fadeTimer); if (win) done?.(); }
  }, 16);
}
function show(dark) {
  const win = ctx.window();
  clear();
  if (dark) { win.webContents.send('pad:cover'); win.setOpacity(1); }
  else if (win.isMinimized() || !win.isFocused()) win.setOpacity(0);
  ctx.front();
  ctx.focusWindow(win).catch(() => {}); // Windows often refuses win.focus() when another program is in front
  if (dark) deskTimer = setTimeout(() => ctx.window()?.webContents.send('pad:wake'), ctx.display.warmup());
  // Windows plays its own zoom on a window that comes back: the fade starts after it.
  else deskTimer = setTimeout(() => { if (!ctx.window()) return; ctx.window().webContents.send('pad:fade'); fade(1, 450); }, 250);
}
const onLock = () => { locked = true; };
function onUnlock() {
  locked = false;
  const s = atUnlock;
  atUnlock = null;
  if (s && ctx.window() && !playing()) show(s.dark);
}

module.exports = {
  start(c) { ctx = c; powerMonitor.on('lock-screen', onLock); powerMonitor.on('unlock-screen', onUnlock); },
  stop() {
    clear();
    atUnlock = null;
    powerMonitor.off('lock-screen', onLock); powerMonitor.off('unlock-screen', onUnlock);
    const win = ctx?.window();
    if (win && !win.isDestroyed()) win.setOpacity(1); // removed halfway through a fade
  },
  presence(connected) {
    const win = ctx.window();
    if (!win || playing()) return;
    console.log(`[pad] ${connected ? 'collegato: mostro il launcher' : 'scollegato: passo al desktop'}`);
    atUnlock = null;
    if (connected) {
      const dark = ctx.display.dark();
      if (dark) ctx.display.light();
      if (locked) atUnlock = { dark }; else show(dark);
    } else {
      clear();
      ctx.hideOverlay(); // the preview from Settings
      if (win.isMinimized()) return;
      win.webContents.send('pad:sleep');
      fade(0, 350, async () => {
        if (ctx.playing()?.away) await ctx.showDesktop(); else win.minimize();
        deskTimer = setTimeout(() => ctx.window()?.setOpacity(1), 400); // out of sight by now: any other way back shows it whole
      });
    }
  },
};
