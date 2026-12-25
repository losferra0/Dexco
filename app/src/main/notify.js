// In-game notifications (achievement unlocked, play-time reminder): a click-through, never-focused,
// always-on-top transparent window over the game. Styled with the game's colors and art.
const { BrowserWindow, screen, ipcMain } = require('electron');
const path = require('path');
const { lockWindow } = require('./lockWindow');

let nw = null;
let ready = null;
let look = {}; // { pos, ms } from Settings › Notifiche

function create() {
  const { bounds } = screen.getPrimaryDisplay();
  nw = new BrowserWindow({
    ...bounds,
    show: false, frame: false, transparent: true, resizable: false, movable: false, focusable: false,
    skipTaskbar: true, alwaysOnTop: true, hasShadow: false, fullscreenable: false,
    backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, '..', 'preload.js') },
  });
  nw.setAlwaysOnTop(true, 'screen-saver');
  nw.setIgnoreMouseEvents(true);
  lockWindow(nw);
  nw.loadFile(path.join(__dirname, '..', 'renderer', 'notify.html'));
  nw.on('closed', () => { nw = null; ready = null; });
  ready = new Promise((r) => nw.webContents.once('did-finish-load', r));
  return ready;
}

// n: { kind: 'ach' | 'remind', label, title, text, icon, art, palette }
async function push(n) {
  if (!nw) await create(); else await ready;
  nw.setBounds(screen.getPrimaryDisplay().bounds);
  nw.webContents.send('notify:show', { ...look, ...n });
  if (!nw.isVisible()) nw.showInactive();
  nw.moveTop();
}

ipcMain.handle('notify:idle', () => nw?.hide()); // the page's queue is empty

module.exports = { push, style: (o) => { look = o; } };
