// EA app: games register under HKLM\SOFTWARE\[WOW6432Node\]EA Games\<name> (Install Dir);
// <InstallDir>\__Installer\installerdata.xml has the title and launcher exe.
// EA app's own install list (ProgramData\EA Desktop\<hash>\IS) is encrypted, so it's not used.
// Copies installed through Steam/Epic are skipped: those sources already list them.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { unescape } = require('../xml');

const KEYS = ['HKLM\\SOFTWARE\\WOW6432Node\\EA Games', 'HKLM\\SOFTWARE\\EA Games'];

const regQuery = (key) => new Promise((resolve) => {
  execFile('reg', ['query', key, '/s'], { encoding: 'utf8', windowsHide: true, timeout: 3000 }, (err, out) => resolve(err ? '' : out));
});

// Parses `reg query /s` output into { keyPath: { valueName: data } }.
function parseReg(out) {
  const res = {}; let cur = null;
  for (const line of out.split(/\r?\n/)) {
    if (/^HKEY_/.test(line)) { cur = res[line.trim()] = {}; continue; }
    const m = line.match(/^\s{4}(.+?)\s{4}REG_\w+\s{4}(.*)$/);
    if (m && cur) cur[m[1]] = m[2];
  }
  return res;
}

function readInstallerData(dir) {
  let xml;
  try { xml = fs.readFileSync(path.join(dir, '__Installer', 'installerdata.xml'), 'utf8'); } catch { return {}; }
  const title = (xml.match(/<gameTitle locale="en_US">([^<]+)</) || xml.match(/<gameTitle[^>]*>([^<]+)</) || [])[1];
  const contentId = (xml.match(/<contentID>([^<]+)</) || [])[1];
  let exe; let args;
  for (const l of xml.match(/<launcher\b[\s\S]*?<\/launcher>/g) || []) {
    if (/<trial>1<\/trial>/.test(l)) continue;
    const fp = (l.match(/<filePath>([^<]+)</) || [])[1];
    if (!fp) continue;
    exe = path.join(dir, unescape(fp).replace(/^\[[^\]]*\]/, ''));
    args = unescape((l.match(/<parameters>([^<]*)</) || [])[1]);
    break;
  }
  return { title: unescape(title), contentId, exe, args };
}

async function scan() {
  const regs = Object.assign({}, ...(await Promise.all(KEYS.map(regQuery))).map(parseReg));
  const seen = new Set(); const games = [];
  for (const [key, vals] of Object.entries(regs)) {
    const dir = vals['Install Dir'];
    if (!dir || seen.has(dir.toLowerCase())) continue;
    seen.add(dir.toLowerCase());
    if (/\\steamapps\\/i.test(dir) || fs.existsSync(path.join(dir, '.egstore'))) continue;
    if (!fs.existsSync(dir)) continue;
    const info = readInstallerData(dir);
    if (!info.exe || !fs.existsSync(info.exe)) continue;
    const name = path.basename(key);
    games.push({
      id: `ea:${info.contentId || name}`,
      source: 'ea',
      title: info.title || (vals.DisplayName || name).replace(/\s*\(x64\)$/, ''),
      installed: true,
      installDir: dir,
      launch: { type: 'exe', target: info.exe, args: info.args ? info.args.split(/\s+/).filter(Boolean) : [], cwd: dir },
      images: {},
      stats: {},
    });
  }
  return games;
}

module.exports = { scan, _test: { parseReg, readInstallerData } };
