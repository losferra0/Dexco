// Xbox app (PC Game Pass / Microsoft Store GDK games): <drive>:\<root>\*\Content\MicrosoftGame.config,
// where roots come from <drive>:\.GamingRoot. PackageFamilyName is computed from Identity Name + Publisher
// (same algorithm Windows uses), so no PowerShell/Get-AppxPackage call is needed.
// shortcut: legacy UWP Store games in WindowsApps (no MicrosoftGame.config) are not listed.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { unescape } = require('../xml');

// Publisher id = Crockford base32 of the first 8 bytes of SHA-256(UTF-16LE publisher).
function publisherId(publisher) {
  const h = crypto.createHash('sha256').update(Buffer.from(publisher, 'utf16le')).digest().subarray(0, 8);
  const bits = [...h].map((b) => b.toString(2).padStart(8, '0')).join('') + '0';
  const A = '0123456789abcdefghjkmnpqrstvwxyz';
  let s = '';
  for (let i = 0; i < 65; i += 5) s += A[parseInt(bits.slice(i, i + 5), 2)];
  return s;
}

function gamingRoots() {
  const roots = [];
  for (let c = 67; c <= 90; c++) { // C..Z
    const drive = `${String.fromCharCode(c)}:\\`;
    let buf;
    try { buf = fs.readFileSync(path.join(drive, '.GamingRoot')); } catch { continue; }
    if (buf.toString('latin1', 0, 4) !== 'RGBX') continue;
    for (const rel of buf.subarray(8).toString('utf16le').split('\0').filter(Boolean)) roots.push(path.join(drive, rel));
  }
  return roots;
}

const attr = (xml, tag, name) => unescape((xml.match(new RegExp(`<${tag}\\b[^>]*\\s${name}="([^"]*)"`)) || [])[1]);

function readGame(dir) {
  const content = path.join(dir, 'Content');
  let xml;
  try { xml = fs.readFileSync(path.join(content, 'MicrosoftGame.config'), 'utf8'); } catch { return null; }
  const name = attr(xml, 'Identity', 'Name');
  const publisher = attr(xml, 'Identity', 'Publisher');
  if (!name || !publisher) return null;
  // Launch id = appxmanifest Application Id when present (what shell:AppsFolder uses), else the config's Executable Id.
  let appId;
  try { appId = attr(fs.readFileSync(path.join(content, 'appxmanifest.xml'), 'utf8'), 'Application', 'Id'); } catch { /* none */ }
  appId = appId || attr(xml, 'Executable', 'Id') || 'Game';
  const pfn = `${name}_${publisherId(publisher)}`;
  const img = (n) => {
    const rel = attr(xml, 'ShellVisuals', n);
    const p = rel && path.join(content, rel);
    return p && fs.existsSync(p) ? pathToFileURL(p).href : undefined;
  };
  const images = {
    hero: img('SplashScreenImage'),
    logo: img('StoreLogo'),
    icon: img('Square480x480Logo') || img('Square150x150Logo'),
  };
  return {
    id: `xbox:${name}`,
    source: 'xbox',
    title: attr(xml, 'ShellVisuals', 'DefaultDisplayName') || path.basename(dir),
    installed: true,
    installDir: dir,
    launch: { type: 'exe', target: 'explorer.exe', args: [`shell:AppsFolder\\${pfn}!${appId}`] },
    images: Object.fromEntries(Object.entries(images).filter(([, v]) => v)),
    stats: {},
  };
}

const roots = gamingRoots();

async function scan() {
  const games = [];
  for (const root of roots) {
    let dirs = [];
    try { dirs = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()); } catch { continue; }
    for (const d of dirs) {
      const g = readGame(path.join(root, d.name));
      if (g) games.push(g);
    }
  }
  return games;
}

module.exports = { scan, watchPaths: roots, _test: { publisherId, readGame } };
