'use strict';
// Dexco's own windows carry the preload (window.launcher), and any page they navigate to would get it too:
// they stay on the page they were opened with. Reloading it is allowed (language change).
function lockWindow(bw) {
  const wc = bw.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (e) => { if (e.url !== wc.getURL()) e.preventDefault(); });
}

module.exports = { lockWindow };
