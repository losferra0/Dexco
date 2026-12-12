const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const U = require('../src/main/community/hostUtil');

function tmp() { return fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'dexco-host-'))); }

test('sizeOver: small, big, early stop, odd values', () => {
  assert.strictEqual(U.sizeOver({ a: [1, 2, 'x'] }, 1000), false);
  assert.strictEqual(U.sizeOver('x'.repeat(2000), 1000), true);
  assert.strictEqual(U.sizeOver(new Array(1e6).fill('abc'), 1000), true);
  assert.strictEqual(U.sizeOver([{ k: 'y'.repeat(600) }, { k: 'y'.repeat(600) }], 1000), true);
  const cyc = {}; cyc.self = cyc;
  assert.strictEqual(U.sizeOver(cyc, 1000), true);
  assert.strictEqual(U.sizeOver(undefined, 1000), false);
  assert.strictEqual(U.sizeOver(() => 1, 1000), true);
  assert.strictEqual(U.MAX_ARG_BYTES, 2 * 1024 * 1024);
});

test('requestAllowed: page, own folder, traversal, other files, network', () => {
  const root = tmp();
  const dir = path.join(root, 'int');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'main.js'), '');
  fs.writeFileSync(path.join(root, 'secret.txt'), '');
  const page = path.join(root, 'app', 'integration.html');
  const f = { pageFile: page, dir, network: ['api.example.com'] };
  assert.ok(U.requestAllowed(pathToFileURL(page).href + '?main=x', f));
  assert.ok(U.requestAllowed(pathToFileURL(path.join(dir, 'main.js')).href, f));
  assert.ok(!U.requestAllowed(pathToFileURL(path.join(root, 'secret.txt')).href, f));
  assert.ok(!U.requestAllowed(pathToFileURL(path.join(dir, 'main.js')).href.replace('/int/main.js', '/int/../secret.txt'), f));
  assert.ok(!U.requestAllowed(pathToFileURL(path.join(dir, 'missing.js')).href, f));
  assert.ok(!U.requestAllowed('file://server/share/x.js', f));
  assert.ok(!U.requestAllowed('file:///C:/Windows/win.ini', f));
  assert.ok(U.requestAllowed('https://api.example.com/v1', f));
  assert.ok(U.requestAllowed('https://cdn.api.example.com/x.png', f));
  assert.ok(U.requestAllowed('wss://api.example.com/socket', f));
  assert.ok(!U.requestAllowed('http://api.example.com/v1', f));
  assert.ok(!U.requestAllowed('ws://api.example.com/v1', f));
  assert.ok(!U.requestAllowed('https://example.com/', f));
  assert.ok(!U.requestAllowed('https://api.example.com.evil.net/', f));
  assert.ok(!U.requestAllowed('devtools://devtools/x', f));
  assert.ok(!U.requestAllowed('chrome://gpu', f));
  assert.ok(!U.requestAllowed('not a url', f));
});

test('proxyBypass: declared domains and their subdomains only, loopback not bypassed', () => {
  assert.strictEqual(U.proxyBypass([]), '<-loopback>');
  assert.strictEqual(U.proxyBypass(['API.Example.com', 'bad host;x', 5]), '<-loopback>,api.example.com,*.api.example.com');
});

test('cleanStats: copies known numbers only', () => {
  const inStats = { playtimeMinutes: 61.6, lastPlayed: '2026-12-01T10:00:00Z', achievements: { unlocked: 3, total: 10, extra: 'x' }, evil: { a: 1 } };
  const out = U.cleanStats(inStats);
  assert.deepStrictEqual(out, { playtimeMinutes: 62, lastPlayed: '2026-12-01T10:00:00Z', achievements: { unlocked: 3, total: 10 } });
  assert.notStrictEqual(out.achievements, inStats.achievements);
  assert.strictEqual(U.cleanStats({ playtimeMinutes: -1, lastPlayed: 'nope', achievements: { unlocked: 5, total: 2 } }), undefined);
  assert.strictEqual(U.cleanStats({ playtimeMinutes: Infinity }), undefined);
  assert.strictEqual(U.cleanStats(null), undefined);
  assert.strictEqual(U.cleanStats([1]), undefined);
  assert.strictEqual(U.cleanStats({ __proto__: { playtimeMinutes: 5 } }), undefined);
});

test('cleanNotify: title needed, lengths capped, name always shown', () => {
  assert.strictEqual(U.cleanNotify({ text: 'x' }, 'Int'), null);
  assert.strictEqual(U.cleanNotify('x', 'Int'), null);
  const n = U.cleanNotify({ title: ' Hi\u0007 ', text: 'y'.repeat(500), where: 'Discord' }, 'Int');
  assert.strictEqual(n.title, 'Hi');
  assert.strictEqual(n.text.length, 300);
  assert.strictEqual(n.where, 'Discord · Int');
  assert.strictEqual(U.cleanNotify({ title: 'a' }, 'Int').where, 'Int');
  assert.strictEqual(U.cleanNotify({ title: 'a', icon: 5 }, 'Int').icon, null);
});

test('parseRegValues: first key only, empty data', () => {
  const out = [
    '', 'HKEY_CURRENT_USER\\Software\\X',
    '    Path    REG_SZ    C:\\Games\\X',
    '    Count    REG_DWORD    0x3',
    '    Empty    REG_SZ    ',
    '    (Default)    REG_SZ',
    '', 'HKEY_CURRENT_USER\\Software\\X\\Sub',
    '    Other    REG_SZ    no',
  ].join('\r\n');
  assert.deepStrictEqual(U.parseRegValues(out), { Path: 'C:\\Games\\X', Count: '0x3', Empty: '', '(Default)': '' });
  assert.deepStrictEqual(U.parseRegValues(''), {});
});

test('regKeyOk / regValueOk: short hives only, no switches', () => {
  assert.ok(U.regKeyOk('HKLM\\SOFTWARE\\X'));
  assert.ok(U.regKeyOk('hkcu\\Software\\X'));
  assert.ok(!U.regKeyOk('HKEY_LOCAL_MACHINE\\SOFTWARE\\X'));
  assert.ok(!U.regKeyOk('HKLM'));
  assert.ok(!U.regKeyOk('\\\\server\\HKLM\\X'));
  assert.ok(!U.regKeyOk('HKLM\\\\X'));
  assert.ok(!U.regKeyOk('HKLM\\X\nY'));
  assert.ok(!U.regKeyOk(5));
  assert.ok(U.regValueOk(undefined));
  assert.ok(U.regValueOk(''));
  assert.ok(U.regValueOk('InstallDir'));
  assert.ok(!U.regValueOk('/s'));
  assert.ok(!U.regValueOk('-x'));
  assert.ok(!U.regValueOk(3));
});

test('makeStore: set, get, delete, limits, prototype keys, size kept in memory', () => {
  const d = U.makeStore(null);
  d.set('a', { n: 1 });
  assert.deepStrictEqual(d.get('a'), { n: 1 });
  assert.strictEqual(d.get('missing'), null);
  assert.strictEqual(d.get('toString'), null);
  d.set('__proto__', 1);
  assert.strictEqual(d.get('__proto__'), 1);
  assert.strictEqual(({}).polluted, undefined);
  d.set('a', undefined);
  assert.strictEqual(d.get('a'), null);
  assert.throws(() => d.set('', 1));
  assert.throws(() => d.set('k'.repeat(201), 1));
  const e = U.makeStore(null, 1000);
  assert.throws(() => e.set('big', 'x'.repeat(2000)));
  e.set('a', 'x'.repeat(600));
  assert.throws(() => e.set('b', 'x'.repeat(600)));
  e.set('a', 'x'.repeat(300)); // replacing frees the old size
  e.set('b', 'x'.repeat(600));
  assert.ok(e.size() <= 1000 && Math.abs(e.size() - e.json().length) < 10);
  const f = U.makeStore({ k: [1, 2], drop: undefined });
  assert.deepStrictEqual(JSON.parse(f.json()), { k: [1, 2] });
});

test('sizeOver: hostile shapes cost little (sparse arrays, typed arrays, wide objects)', () => {
  const sparse = []; sparse.length = 3e7;
  const bytes = new Uint8Array(20 * 1024 * 1024), buf = new ArrayBuffer(20 * 1024 * 1024), floats = { a: new Float64Array(1e6) };
  const t0 = Date.now();
  assert.strictEqual(U.sizeOver(sparse), true);
  assert.strictEqual(U.sizeOver(bytes), true);
  assert.strictEqual(U.sizeOver(buf), true);
  assert.strictEqual(U.sizeOver(floats), true);
  assert.strictEqual(U.sizeOver(new Map([[1, 2]])), true);
  assert.strictEqual(U.sizeOver(new Uint8Array(100)), false);
  assert.ok(Date.now() - t0 < 50, `took ${Date.now() - t0} ms`);
  const wide = {}; for (let i = 0; i < 300000; i++) wide['k' + i] = 1;
  const t1 = Date.now();
  assert.strictEqual(U.sizeOver(wide), true);
  // V8 builds the full key list for for...in before the first key, so this cost scales with the message (whose
  // size IPC already limits), not with the budget: only a loose bound here.
  assert.ok(Date.now() - t1 < 1000, `wide object took ${Date.now() - t1} ms`);
});

test('makeBucket: burst, refill, per key', () => {
  const take = U.makeBucket(20, 40);
  let ok = 0;
  for (let i = 0; i < 100; i++) if (take('a', 1000)) ok++;
  assert.strictEqual(ok, 40);
  assert.strictEqual(take('b', 1000), true);
  assert.strictEqual(take('a', 1000), false);
  assert.strictEqual(take('a', 1050), true); // 50 ms -> one token
  assert.strictEqual(take('a', 1050), false);
  let later = 0;
  for (let i = 0; i < 100; i++) if (take('a', 9000)) later++;
  assert.strictEqual(later, 40); // never more than the burst
});

test('pageHosts: only plain domain names reach the integration page CSP', () => {
  assert.strictEqual(U.pageHosts(['Example.com', '.cdn.example.net.', 'example.com']), 'example.com,cdn.example.net');
  assert.strictEqual(U.pageHosts(["x.com; script-src 'unsafe-eval'", 'a b.com', 'x.com:443', '*.x.com', 'https://x.com', '', 5, null]), '');
  assert.strictEqual(U.pageHosts(undefined), '');
});
