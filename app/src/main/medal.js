// Medal.tv (clipping app), an official feature (see features.js) for those who prefer it to Dexco's own clips:
// saves a clip/screenshot by pressing Medal's own hotkeys (Medal has no public API for that).
const fs = require('fs');
const path = require('path');
const { pressKey } = require('./running');

let ctx = null;
const present = () => fs.existsSync(path.join(process.env.LOCALAPPDATA || '', 'Medal', 'Medal.exe'));

module.exports = {
  start(c) { ctx = c; },
  stop() { /* nothing runs on its own */ },
  present,
  info: () => (present() ? { clip: ctx.getSettings().medalClipKey, shot: ctx.getSettings().medalShotKey, live: true, medal: true } : null),
  // The overlay goes first, so it is not in the picture and the key reaches Medal over the game.
  async capture(kind) {
    const key = ctx.getSettings()[kind === 'shot' ? 'medalShotKey' : 'medalClipKey'];
    if (!key) return false;
    ctx.hideOverlay();
    await new Promise((r) => setTimeout(r, 600));
    await pressKey(key);
    return true;
  },
};
