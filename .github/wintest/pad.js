const { app, BrowserWindow, powerMonitor } = require('electron'); const path = require('path'), fs = require('fs');
const A = path.resolve(__dirname, '../../app'); const out = [];
const end = () => { fs.writeFileSync(path.join(A, 'pad.txt'), out.join('%0A')); app.exit(); };
process.on('uncaughtException', (e) => { out.push('ERR ' + e.stack.split('\n').slice(0, 3).join(' ')); end(); }); setTimeout(() => { out.push('timeout'); end(); }, 40000);
app.whenReady().then(async () => {
  const wait = (n) => new Promise((r) => setTimeout(r, n));
  const display = require(A + '/src/main/display.js'), R = require(A + '/src/main/running.js'), pad = require(A + '/extensions/paddesk/main.js');
  const w = new BrowserWindow({ width: 600, height: 400 }); await w.loadURL('data:text/html,x'); w.focus();
  const send = w.webContents.send.bind(w.webContents); w.webContents.send = (m, ...a) => { out.push('send ' + m); send(m, ...a); };
  const st = (k) => out.push(`${k}: min=${w.isMinimized()} visible=${w.isVisible()} opacity=${w.getOpacity()}`);
  display.watch(w, powerMonitor); await wait(500); out.push('dark at start ' + display.dark());
  pad.start({ window: () => w, playing: () => null, hideOverlay() {}, showDesktop: R.showDesktop, focusWindow: R.focusWindow, display, front: () => { if (w.isMinimized()) w.restore(); w.show(); w.focus(); } });
  pad.presence(false); await wait(1200); st('docked');
  pad.presence(true); await wait(1500); st('picked up');
  powerMonitor.emit('suspend'); pad.presence(true); await wait(200); st('screen off'); await wait(4300); st('after 4 s');
  pad.stop(); end();
});
