// In-game overlay: a transparent, always-on-top window over the running game.
// Shows over borderless/windowed games; exclusive-fullscreen games draw over every other window.
const { BrowserWindow, screen } = require('electron');
const path = require('path');
const { lockWindow } = require('./lockWindow');

let ow = null;
let open = false;
let closing = false; // from hide() until the page's exit animation is over
let closeTimer = null;
let onHidden = () => {}; // the overlay is off the screen (closed, or its window is gone)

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
  lockWindow(ow);
  ow.loadFile(path.join(__dirname, '..', 'renderer', 'overlay.html'));
  ow.webContents.on('render-process-gone', () => ow?.destroy()); // 'closed' below: the game must not stay paused
  ow.on('closed', () => { ow = null; open = closing = false; clearTimeout(closeTimer); onHidden(); });
  return new Promise((r) => ow.webContents.once('did-finish-load', r));
}

// info: what the overlay shows (game title/art, session start, achievements count).
async function show(info) {
  if (!ow) await create();
  closing = false; clearTimeout(closeTimer); // reopened while closing
  ow.setBounds(screen.getPrimaryDisplay().bounds);
  ow.webContents.send('overlay:open', info);
  ow.show();
  ow.moveTop();
  ow.focus();
  open = true;
  // Keys must reach the overlay, not the game: Windows often keeps the game in front after focus().
  await require('./running').focusWindow(ow).catch(() => {});
}

function hide() {
  if (!ow || !open) return;
  open = false; closing = true;
  ow.webContents.send('overlay:close'); // the page plays its exit animation, then asks for 'overlay:hidden'
  closeTimer = setTimeout(hidden, 1500); // the page did not answer
}

function hidden() {
  if (!closing) return; // late answer: already hidden, or opened again meanwhile
  closing = false; clearTimeout(closeTimer);
  if (ow) require('./community/panels').hide(ow);
  ow?.hide();
  onHidden();
}

const send = (action) => ow?.webContents.send('overlay:nav', action);

module.exports = { show, hide, hidden, send, isOpen: () => open, onHidden: (cb) => { onHidden = cb; } };
