// Ubisoft Connect: HKLM\SOFTWARE\WOW6432Node\Ubisoft\Launcher\Installs\<id>\InstallDir.
// Title = install folder name (the launcher's configurations cache is a binary blob; not parsed).
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const KEY = 'HKLM\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs';

async function scan() {
  const out = await new Promise((resolve) => {
    execFile('reg', ['query', KEY, '/s'], { encoding: 'utf8', windowsHide: true, timeout: 3000 }, (err, o) => resolve(err ? '' : o));
  });
  const games = []; let id = null;
  for (const line of out.split(/\r?\n/)) {
    const k = line.match(/\\Installs\\(\d+)\s*$/);
    if (k) { id = k[1]; continue; }
    const v = line.match(/^\s{4}InstallDir\s{4}REG_SZ\s{4}(.+)$/);
    if (!v || !id) continue;
    const dir = path.normalize(v[1].trim());
    // Steam copies are listed by steam.js.
    if (/\\steamapps\\/i.test(dir) || !fs.existsSync(dir)) continue;
    games.push({
      id: `ubisoft:${id}`,
      source: 'ubisoft',
      title: path.basename(dir.replace(/[\\/]+$/, '')),
      installed: true,
      launch: { type: 'uri', target: `uplay://launch/${id}/0` },
      installDir: dir,
      images: {},
      stats: {},
    });
  }
  return games;
}

module.exports = { scan };
