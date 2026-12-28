// Desktop without the controller, an official feature (see features.js).
// Pad put on its dock (it disconnects): Dexco leaves the screen to the Windows desktop. Picked up again: Dexco
// comes back with its own animation. A game being played is left alone both ways: the battery may have died, or
// the player moved to the mouse.
let ctx = null, timer = null;

module.exports = {
  start(c) { ctx = c; },
  stop() { clearTimeout(timer); },
  presence(connected) {
    const win = ctx.window(), game = ctx.playing();
    if (!win || (game && !game.away)) return;
    console.log(`[pad] ${connected ? 'collegato: mostro il launcher' : 'scollegato: passo al desktop'}`);
    clearTimeout(timer);
    if (connected) {
      ctx.front();
      ctx.focusWindow(win).catch(() => {}); // Windows often refuses win.focus() when another program is in front
      win.webContents.send('pad:wake');
    } else {
      ctx.hideOverlay(); // the preview from Settings
      if (win.isMinimized()) return;
      win.webContents.send('pad:sleep');
      timer = setTimeout(() => { if (ctx.playing()?.away) ctx.showDesktop(); else ctx.window()?.minimize(); }, 350); // after the page's animation
    }
  },
};
