// In-game overlay: a transparent, always-on-top window over the running game.
// Shows over borderless/windowed games; exclusive-fullscreen games draw over every other window.
const { BrowserWindow, screen } = require('electron');
const path = require('path');

let ow = null;
let open = false;

function create() {
  const { bounds } = screen.getPrimaryDisplay();
  ow = new BrowserWindow({
    ...bounds,
    show: false, frame: false, transparent: true, resizable: false, movable: false,
    skipTaskbar: true, alwaysOnTop: true, hasShadow: false, fullscreenable: false,
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, '..', 'preload.js') },
  });
  ow.setAlwaysOnTop(true, 'screen-saver');
  ow.loadFile(path.join(__dirname, '..', 'renderer', 'overlay.html'));
  ow.on('closed', () => { ow = null; open = false; });
  return new Promise((r) => ow.webContents.once('did-finish-load', r));
}

// info: what the overlay shows (game title/art, session start, achievements count).
async function show(info) {
  if (!ow) await create();
  ow.setBounds(screen.getPrimaryDisplay().bounds);
  ow.webContents.send('overlay:open', info);
  ow.show();
  ow.moveTop();
  ow.focus();
  open = true;
  // Keys must reach the overlay, not the game: Windows often keeps the game in front after focus().
  require('./running').focusWindow(ow).catch(() => {});
}

function hide() {
  if (!ow || !open) return;
  open = false;
  ow.webContents.send('overlay:close'); // the page plays its exit animation, then asks for 'overlay:hidden'
}

function hidden() { open = false; if (ow) { require('./discord').hide(ow); require('./community/panels').hide(ow); } ow?.hide(); }

const send = (action) => ow?.webContents.send('overlay:nav', action);

module.exports = { show, hide, hidden, send, isOpen: () => open };
