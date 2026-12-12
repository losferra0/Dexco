const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const g = require('../src/main/community/guard');

function tmp() { return fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'dexco-guard-'))); }
function fixture() {
  const root = tmp();
  fs.mkdirSync(path.join(root, 'a'));
  fs.writeFileSync(path.join(root, 'a', 'b.txt'), 'x');
  fs.writeFileSync(path.join(root, 'a', 'game.exe'), 'x');
  fs.writeFileSync(path.join(root, 'a', 'cover.png'), 'x');
  return root;
}
const perms = (o) => Object.assign({ notify: false, games: true, panel: null, network: [], files: [], registry: [], launch: [] }, o);

test('pathAllowed: inside, traversal, case', () => {
  const root = fixture();
  assert.ok(g.pathAllowed(root + '\\a\\b.txt', [root]));
  assert.strictEqual(g.pathAllowed(root + '\\a\\..\\..\\x', [root]), null);
  assert.strictEqual(g.pathAllowed(path.dirname(root), [root]), null);
  assert.ok(g.pathAllowed(root.toUpperCase() + '\\A\\B.TXT', [root]));
  assert.strictEqual(g.pathAllowed(root + '\\a\\nope.txt', [root]), null);
  assert.strictEqual(g.pathAllowed(root + '\\a\\b.txt', [root + '\\missing']), null);
  assert.strictEqual(g.pathAllowed('a\\b.txt', [root]), null);
  assert.strictEqual(g.pathAllowed(root + '\\a\\b.txt', []), null);
  assert.strictEqual(g.pathAllowed(root + '\\a\\b.txt:evil', [root]), null);
  assert.strictEqual(g.pathAllowed(null, [root]), null);
});

test('pathAllowed: sibling with common prefix is rejected', () => {
  const root = fixture();
  const sib = root + '-evil';
  fs.mkdirSync(sib);
  fs.writeFileSync(path.join(sib, 'f.txt'), 'x');
  assert.strictEqual(g.pathAllowed(sib + '\\f.txt', [root]), null);
});

test('pathAllowed: junction pointing outside is rejected', () => {
  const root = fixture();
  const j = path.join(root, 'j');
  fs.symlinkSync(os.tmpdir(), j, 'junction');
  assert.strictEqual(g.pathAllowed(j, [root]), null);
  assert.strictEqual(g.pathAllowed(j + '\\anything', [root]), null);
});

test('expandPath', () => {
  assert.strictEqual(g.expandPath('\\\\server\\share\\x'), null);
  assert.strictEqual(g.expandPath('//server/share/x'), null);
  assert.strictEqual(g.expandPath('\\\\?\\C:\\x'), null);
  assert.strictEqual(g.expandPath('%NOPE_DEXCO%\\x', {}), null);
  assert.strictEqual(g.expandPath('%A%\\x', { a: 'C:\\r' }), 'C:\\r\\x');
  assert.strictEqual(g.expandPath('%A%\\x', { A: '\\\\srv\\s' }), null);
  assert.strictEqual(g.expandPath('C:\\x\0y'), null);
  assert.strictEqual(g.expandPath(5), null);
});

test('registryAllowed', () => {
  assert.strictEqual(g.registryAllowed('HKLM\\SOFTWARE\\Esempio\\Sub', ['HKLM\\SOFTWARE\\Esempio']), true);
  assert.strictEqual(g.registryAllowed('hklm\\software\\esempio', ['HKLM\\SOFTWARE\\Esempio']), true);
  assert.strictEqual(g.registryAllowed('HKLM\\SOFTWARE\\EsempioX', ['HKLM\\SOFTWARE\\Esempio']), false);
  assert.strictEqual(g.registryAllowed('HKLM\\SOFTWARE', ['HKLM\\SOFTWARE\\Esempio']), false);
  assert.strictEqual(g.registryAllowed('HKLM\\SOFTWARE\\x', ['']), false);
  assert.strictEqual(g.registryAllowed('HKLM\\SOFTWARE\\Esempio\\..\\Other', ['HKLM\\SOFTWARE\\Esempio']), false);
});

test('hostAllowed', () => {
  assert.strictEqual(g.hostAllowed('https://api.x.com/a', ['x.com']), true);
  assert.strictEqual(g.hostAllowed('https://x.com/a', ['x.com']), true);
  assert.strictEqual(g.hostAllowed('https://evilx.com', ['x.com']), false);
  assert.strictEqual(g.hostAllowed('https://x.com.evil.com', ['x.com']), false);
  assert.strictEqual(g.hostAllowed('http://x.com', ['x.com']), false);
  assert.strictEqual(g.hostAllowed('https://x.com@evil.com/', ['x.com']), false);
  assert.strictEqual(g.hostAllowed('https://evil.com\\@x.com/', ['x.com']), false);
  assert.strictEqual(g.hostAllowed('https://API.X.COM./a', ['x.com']), true);
  assert.strictEqual(g.hostAllowed('not a url', ['x.com']), false);
  assert.strictEqual(g.hostAllowed('https://x.com', []), false);
});

test('checkLaunch: uri', () => {
  assert.strictEqual(g.checkLaunch({ type: 'uri', target: 'steam://run/1' }, perms({ launch: ['steam'] })), true);
  assert.strictEqual(g.checkLaunch({ type: 'uri', target: 'STEAM://run/1' }, perms({ launch: ['steam'] })), true);
  assert.strictEqual(g.checkLaunch({ type: 'uri', target: 'epic://x' }, perms({ launch: ['steam'] })), false);
  for (const s of ['http', 'https', 'file', 'javascript', 'data', 'vbscript']) {
    assert.strictEqual(g.checkLaunch({ type: 'uri', target: s + '://x' }, perms({ launch: [s] })), false, s);
  }
  assert.strictEqual(g.checkLaunch({ type: 'uri', target: 'javascript:alert(1)' }, perms({ launch: ['javascript'] })), false);
  assert.strictEqual(g.checkLaunch({ type: 'uri', target: ' steam://x' }, perms({ launch: ['steam'] })), false);
  assert.strictEqual(g.checkLaunch({ type: 'uri', target: 'c:\\windows\\system32\\calc.exe' }, perms({ launch: ['c'] })), false);
  assert.strictEqual(g.checkLaunch({ type: 'uri', target: 'steam://x', args: 'no' }, perms({ launch: ['steam'] })), false);
  assert.strictEqual(g.checkLaunch(null, perms({ launch: ['steam'] })), false);
  assert.strictEqual(g.checkLaunch({ type: 'cmd', target: 'steam://x' }, perms({ launch: ['steam'] })), false);
  // "exe" is the run-programs permission, never a URI scheme
  for (const t of ['exe://x', 'EXE:foo']) {
    assert.strictEqual(g.checkLaunch({ type: 'uri', target: t }, perms({ launch: ['exe', 'steam'] })), false, t);
  }
});

test('checkLaunch: exe', () => {
  const root = fixture();
  const exe = root + '\\a\\game.exe';
  assert.strictEqual(g.checkLaunch({ type: 'exe', target: exe }, perms({ files: [root], launch: ['exe'] })), true);
  assert.strictEqual(g.checkLaunch({ type: 'exe', target: exe, args: ['-x'], cwd: root + '\\a' }, perms({ files: [root], launch: ['exe'] })), true);
  assert.strictEqual(g.checkLaunch({ type: 'exe', target: exe }, perms({ files: [root] })), false); // files alone don't run programs
  assert.strictEqual(g.checkLaunch({ type: 'exe', target: exe }, perms({ files: [root], launch: ['steam'] })), false);
  assert.strictEqual(g.checkLaunch({ type: 'exe', target: exe }, perms({ files: [] })), false);
  assert.strictEqual(g.checkLaunch({ type: 'exe', target: exe, cwd: os.tmpdir() }, perms({ files: [root] })), false);
  assert.strictEqual(g.checkLaunch({ type: 'exe', target: exe, args: [1] }, perms({ files: [root] })), false);
  assert.strictEqual(g.checkLaunch({ type: 'exe', target: 'C:\\Windows\\System32\\cmd.exe' }, perms({ files: [root] })), false);
  assert.strictEqual(g.checkLaunch({ type: 'exe', target: root + '\\a\\b.txt' }, perms({ files: [root] })), false);
});

test('checkImage', () => {
  const root = fixture();
  const p = perms({ files: [root], network: ['x.com'] });
  assert.strictEqual(g.checkImage(root + '\\a\\cover.png', p), 'local');
  assert.strictEqual(g.checkImage('file:///' + (root + '\\a\\cover.png').replace(/\\/g, '/'), p), 'local');
  assert.strictEqual(g.checkImage('file://server/share/x.png', p), null);
  assert.strictEqual(g.checkImage('C:\\Windows\\win.ini', p), null);
  assert.strictEqual(g.checkImage('https://cdn.x.com/i.png', p), 'remote');
  assert.strictEqual(g.checkImage('https://evil.com/i.png', p), null);
  assert.strictEqual(g.checkImage('http://x.com/i.png', p), null);
  assert.strictEqual(g.checkImage('data:image/png;base64,AAAA', p), null);
  assert.strictEqual(g.checkImage(42, p), null);
});

test('sanitizeGames', () => {
  const root = fixture();
  const p = perms({ launch: ['steam'], files: [root], network: ['x.com'] });
  const ok = { id: '7', title: 'A', launch: { type: 'uri', target: 'steam://x' } };
  const out = g.sanitizeGames('myint', [ok], p);
  assert.strictEqual(out[0].id, 'myint:7');
  assert.strictEqual(out[0].source, 'myint');
  assert.strictEqual(out[0].installed, true);

  const list = [
    Object.assign({}, ok, { id: 'forged', source: 'steam', evil: 1, installed: false, stats: { playtime: 3 } }),
    { id: '8', title: 'bad launch', launch: { type: 'uri', target: 'https://x.com' } },
    { id: '', title: 'no id', launch: ok.launch },
    { id: '9', launch: ok.launch },
    { id: '10', title: 'imgs', launch: ok.launch, images: {
      cover: root + '\\a\\cover.png', hero: 'https://evil.com/h.png', logo: 'https://x.com/l.png', icon: 'C:\\Windows\\win.ini', bogus: 'https://x.com/z' } },
    null, 5, 'str',
  ];
  const r = g.sanitizeGames('myint', list, p);
  assert.deepStrictEqual(r.map((x) => x.id), ['myint:forged', 'myint:10']);
  assert.strictEqual(r[0].source, 'myint');
  assert.strictEqual(r[0].evil, undefined);
  assert.strictEqual(r[0].installed, false);
  assert.deepStrictEqual(r[0].stats, { playtime: 3 });
  assert.deepStrictEqual(Object.keys(r[1].images).sort(), ['cover', 'logo']);
  assert.strictEqual(r[1].images.logo, 'https://x.com/l.png');
  assert.ok(fs.existsSync(r[1].images.cover));

  const many = Array.from({ length: 10 }, (_, i) => ({ id: String(i), title: 't', launch: ok.launch }));
  assert.strictEqual(g.sanitizeGames('myint', many, p, 3).length, 3);
  assert.deepStrictEqual(g.sanitizeGames('myint', 'nope', p), []);
});

test('makeLimiter', () => {
  const l = g.makeLimiter(5000);
  assert.strictEqual(l('k', 0), true);
  assert.strictEqual(l('k', 1000), false);
  assert.strictEqual(l('k', 5000), true);
  assert.strictEqual(l('other', 5001), true);
});

test('sanitizeGames stores resolved launch paths', () => {
  const root = fixture();
  process.env.DEXCO_TEST_ROOT = root;
  const p = perms({ files: ['%DEXCO_TEST_ROOT%'], launch: ['exe'] });
  const r = g.sanitizeGames('myint', [{ id: '1', title: 't',
    launch: { type: 'exe', target: '%DEXCO_TEST_ROOT%\\a\\game.exe', cwd: '%DEXCO_TEST_ROOT%\\a', args: ['-x'] } }], p);
  delete process.env.DEXCO_TEST_ROOT;
  assert.strictEqual(r.length, 1);
  assert.ok(!r[0].launch.target.includes('%') && !r[0].launch.cwd.includes('%'));
  assert.strictEqual(r[0].launch.target.toLowerCase(), (root + '\\a\\game.exe').toLowerCase());
  assert.deepStrictEqual(r[0].launch.args, ['-x']);
});

test('exe check applies to the resolved file', (t) => {
  const root = fixture();
  fs.writeFileSync(path.join(root, 'a', 'run.bat'), 'x');
  const link = path.join(root, 'a', 'link.exe');
  try { fs.symlinkSync(path.join(root, 'a', 'run.bat'), link, 'file'); }
  catch (e) { return t.skip('file symlinks need privileges: ' + e.code); }
  assert.strictEqual(g.checkLaunch({ type: 'exe', target: link }, perms({ files: [root] })), false);
});
