// Moonlight/Sunshine: tells when a streaming client has finished connecting, from Sunshine's log
// ("CLIENT CONNECTED"), so the start-up animation plays when the person can actually see it.
const fs = require('fs');

const LOG = 'C:\\Program Files\\Sunshine\\config\\sunshine.log';
const stamp = (line) => { const m = line.match(/^\[(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d\.\d+)\]/); return m ? new Date(`${m[1]}T${m[2]}`).getTime() : 0; };

function tail(bytes = 32768) {
  try {
    const fd = fs.openSync(LOG, 'r');
    const { size } = fs.fstatSync(fd);
    const buf = Buffer.alloc(Math.min(bytes, size));
    fs.readSync(fd, buf, 0, buf.length, size - buf.length);
    fs.closeSync(fd);
    return buf.toString('utf8').split(/\r?\n/);
  } catch { return []; }
}

// True when Sunshine has just started this exe (last few seconds) and the client isn't connected yet.
function launchedByStream() {
  const lines = tail();
  const i = lines.findLastIndex((l) => /Executing.*(Arcova|GameLauncher)\.exe/i.test(l));
  if (i < 0 || Date.now() - stamp(lines[i]) > 15000) return false;
  return !lines.slice(i).some((l) => l.includes('CLIENT CONNECTED'));
}

// Calls onConnect each time a client connects (from now on).
function watch(onConnect) {
  let size;
  try { size = fs.statSync(LOG).size; } catch { return; } // no Sunshine
  fs.watchFile(LOG, { interval: 500 }, (cur) => {
    if (cur.size < size) size = 0; // log restarted
    if (cur.size === size) return;
    try {
      const fd = fs.openSync(LOG, 'r');
      const buf = Buffer.alloc(cur.size - size);
      fs.readSync(fd, buf, 0, buf.length, size);
      fs.closeSync(fd);
      size = cur.size;
      if (buf.toString('utf8').includes('CLIENT CONNECTED')) onConnect();
    } catch { /* log busy: next tick */ }
  });
}

module.exports = { launchedByStream, watch };
