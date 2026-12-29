const { execFile, execFileSync, spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const out = []; const say = (k, v) => out.push(k + ' = ' + JSON.stringify(v));
const H = path.resolve('src/main/native/glhelper.exe');
const h = (...a) => { try { return execFileSync(H, a, { encoding: 'utf8' }).trim(); } catch (e) { return 'ERR ' + e.message; } };
const run = (c, a, o = {}) => new Promise((r) => execFile(c, a, { encoding: 'utf8', windowsHide: true, ...o }, (e, x) => r(e ? 'ERR ' + e.message : x)));
(async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'dx-'));
  const ping = path.join(process.env.SystemRoot, 'System32', 'PING.EXE');
  const kids = ['game.exe', 'other.exe'].map((n) => { fs.copyFileSync(ping, path.join(d, n)); return spawn(path.join(d, n), ['-n', '60', '127.0.0.1'], { stdio: 'ignore' }); });
  await new Promise((r) => setTimeout(r, 1500));
  say('count folder (2)', h('count', d)); say('count exe (1)', h('count', path.join(d, 'game.exe')));
  say('anticheat exe (0)', h('anticheat', path.join(d, 'game.exe')));
  say('kill exe (1)', h('kill', path.join(d, 'game.exe'))); await new Promise((r) => setTimeout(r, 800));
  say('other still there (1)', h('count', path.join(d, 'other.exe'))); say('game gone (0)', h('count', path.join(d, 'game.exe')));
  kids.forEach((k) => k.kill());
  const v = 'C:\\Giochi\\Città™ Pokémon 原神';
  execFileSync('powershell', ['-NoProfile', '-Command', `New-Item HKCU:\\Software\\DxT -Force | Out-Null; Set-ItemProperty HKCU:\\Software\\DxT P ([regex]::Unescape('${[...v].map((c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')).join('')}'))`]);
  const val = (s) => (s.match(/REG_SZ\s+(.*?)\r?\n/) || [])[1] || s;
  say('want', v);
  say('reg utf8 today', val(await run('reg', ['query', 'HKCU\\Software\\DxT', '/s'])));
  say('reg chcp 65001', val(await run('cmd', ['/d', '/c', 'chcp 65001>nul & reg query HKCU\\Software\\DxT /s'])));
  say('bytes', (await run('reg', ['query', 'HKCU\\Software\\DxT', '/s'], { encoding: 'buffer' })).subarray(-60).toString('hex'));
  // Export is UTF-16 whatever the code page.
  const f = path.join(d, 'x.reg'); await run('reg', ['export', 'HKCU\\Software\\DxT', f, '/y']); say('reg export', fs.readFileSync(f, 'utf16le').split(/\r?\n/).find((l) => l.startsWith('"P"')));
  // Fake EA and Ubisoft games, read by the app's own code.
  const g = path.join(d, 'Città™ 原神'), WOW = 'HKLM\\SOFTWARE\\WOW6432Node\\'; fs.mkdirSync(path.join(g, '__Installer'), { recursive: true });
  fs.writeFileSync(path.join(g, '__Installer', 'installerdata.xml'), '<contentID>123</contentID><gameTitle locale="en_US">A &amp; B</gameTitle><launcher><filePath>[X]a.exe</filePath></launcher>'); fs.writeFileSync(path.join(g, 'a.exe'), '');
  execFileSync('reg', ['add', WOW + 'EA Games\\Fake', '/v', 'Install Dir', '/d', g, '/f']); execFileSync('reg', ['add', WOW + 'Ubisoft\\Launcher\\Installs\\77', '/v', 'InstallDir', '/d', g, '/f']);
  for (const l of ['ea', 'ubisoft']) say(l, await require(path.resolve('src/main/libraries', l)).scan().catch((e) => e.stack));
  console.log('::notice title=checks::' + out.join('%0A'));
})();
