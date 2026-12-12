const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const m = require('../src/main/community/manifest');

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'dexco-')); }
function pkgDir(root, id, file, content) {
  const d = path.join(root, id);
  fs.mkdirSync(d, { recursive: true });
  if (content !== undefined) fs.writeFileSync(path.join(d, file), typeof content === 'string' ? content : JSON.stringify(content));
  return d;
}
const THEME = {
  id: 'neon-night', name: 'Neon Night', author: 'nome', version: '1.0.0', dexco: '>=0.2.0',
  colors: { mode: 'fixed', accent: '#ff2bd6', bg: '#0b0614', fg: '#f5f0ff' },
  font: 'fonts/Orbitron.woff2', css: 'theme.css',
};
const empty = { notify: false, games: false, panel: null, network: [], files: [], registry: [], launch: [] };

test('satisfies', () => {
  assert.strictEqual(m.satisfies('0.2.0', '>=0.2.0'), true);
  assert.strictEqual(m.satisfies('0.1.9', '>=0.2.0'), false);
  assert.strictEqual(m.satisfies('0.10.0', '>=0.9.0'), true);
  assert.strictEqual(m.satisfies('1.0.0', ''), true);
});

test('readPackage: missing file, bad json, bad id', () => {
  const root = tmp();
  let p = m.readPackage('theme', pkgDir(root, 'empty-one'), '0.2.0');
  assert.strictEqual(p.ok, false); assert.strictEqual(p.error, 'File mancante');
  p = m.readPackage('theme', pkgDir(root, 'broken', 'theme.json', '{nope'), '0.2.0');
  assert.strictEqual(p.ok, false); assert.strictEqual(p.error, 'JSON non valido');
  p = m.readPackage('theme', pkgDir(root, 'other', 'theme.json', { ...THEME }), '0.2.0');
  assert.strictEqual(p.error, 'Id non valido');
  p = m.readPackage('theme', pkgDir(root, 'Bad_Id', 'theme.json', { ...THEME, id: 'Bad_Id' }), '0.2.0');
  assert.strictEqual(p.error, 'Id non valido');
});

test('readPackage: missing field, dexco version, valid', () => {
  const root = tmp();
  let p = m.readPackage('integration', pkgDir(root, 'abc', 'integration.json', { id: 'abc', name: 'A', version: '1.0.0' }), '0.2.0');
  assert.strictEqual(p.error, 'Campo mancante: {f}'); assert.deepStrictEqual(p.errorParams, { f: 'main' });
  p = m.readPackage('theme', pkgDir(root, 'neon-night', 'theme.json', { ...THEME, dexco: '>=9.0.0' }), '0.2.0');
  assert.strictEqual(p.ok, false); assert.strictEqual(p.error, 'Richiede Dexco {v}');
  assert.deepStrictEqual(p.errorParams, { v: '>=9.0.0' });
  const d = pkgDir(root, 'good-one', 'theme.json', { ...THEME, id: 'good-one' });
  p = m.readPackage('theme', d, '0.2.0');
  assert.strictEqual(p.ok, true); assert.strictEqual(p.error, null); assert.strictEqual(p.errorParams, null);
  assert.strictEqual(p.id, 'good-one'); assert.strictEqual(p.kind, 'theme'); assert.strictEqual(p.name, 'Neon Night');
  assert.strictEqual(p.manifest.css, 'theme.css');
});

test('scanDir', () => {
  assert.deepStrictEqual(m.scanDir('theme', path.join(tmp(), 'nope'), '0.2.0'), []);
  const root = tmp();
  pkgDir(root, 'zeta', 'theme.json', { ...THEME, id: 'zeta', name: 'Zeta' });
  pkgDir(root, 'alpha', 'theme.json', { ...THEME, id: 'alpha', name: 'Alpha' });
  pkgDir(root, 'broken');
  fs.writeFileSync(path.join(root, 'file.txt'), 'x');
  const list = m.scanDir('theme', root, '0.2.0');
  assert.deepStrictEqual(list.map(p => p.name), ['Alpha', 'broken', 'Zeta']);
  assert.strictEqual(list[1].ok, false);
});

test('normalizePermissions', () => {
  assert.deepStrictEqual(m.normalizePermissions(undefined), empty);
  const p = m.normalizePermissions({
    notify: true, network: ['A.com', 'a.com', 'b.com'], launch: ['Steam:', 'steam'],
    panel: { url: 'https://x.y/app', title: 'X' }, files: ['C:\\a', 'C:\\a'], registry: ['HKLM\\S'],
  });
  assert.strictEqual(p.notify, true); assert.strictEqual(p.games, false);
  assert.deepStrictEqual(p.network, ['a.com', 'b.com']);
  assert.deepStrictEqual(p.launch, ['steam']);
  assert.deepStrictEqual(p.panel, { url: 'https://x.y/app', title: 'X' });
  assert.deepStrictEqual(p.files, ['C:\\a']);
});

test('newPermissions', () => {
  const req = { ...empty, notify: true };
  assert.notStrictEqual(m.newPermissions(null, req), null);
  assert.strictEqual(m.newPermissions(req, req), null);
  const more = { ...req, network: ['b.com'] };
  assert.deepStrictEqual(m.newPermissions(req, more), { ...empty, network: ['b.com'] });
});

test('describePermissions: exe launch is shown per files root, not as a link', () => {
  const d = m.describePermissions({ ...empty, files: ['C:\\G', 'D:\\H'], launch: ['exe', 'steam'] });
  assert.deepStrictEqual(d, [
    ['Leggere i file in {path}', { path: 'C:\\G' }],
    ['Leggere i file in {path}', { path: 'D:\\H' }],
    ['Avviare programmi in {path}', { path: 'C:\\G' }],
    ['Avviare programmi in {path}', { path: 'D:\\H' }],
    ['Aprire link {scheme}:', { scheme: 'steam' }],
  ]);
});

test('describePermissions', () => {
  const d = m.describePermissions({
    notify: true, games: true, panel: { url: 'https://chat.example.com:8443/app', title: 'T' },
    network: ['a.com', 'b.com'], files: ['C:\\x'], registry: ['HKLM\\S'], launch: ['steam'],
  });
  assert.deepStrictEqual(d, [
    ['Mostrare notifiche', {}],
    ['Aggiungere giochi alla libreria', {}],
    ['Aprire il pannello {title} ({host})', { title: 'T', host: 'chat.example.com:8443' }],
    ['Collegarsi a {host}', { host: 'a.com' }],
    ['Collegarsi a {host}', { host: 'b.com' }],
    ['Leggere i file in {path}', { path: 'C:\\x' }],
    ['Leggere il registro in {key}', { key: 'HKLM\\S' }],
    ['Aprire link {scheme}:', { scheme: 'steam' }],
  ]);
});

test('describePermissions: panel shows the host it loads, title falls back to it', () => {
  assert.deepStrictEqual(m.describePermissions({ ...empty, panel: { url: 'https://evil.example/x', title: 'Discord' } }),
    [['Aprire il pannello {title} ({host})', { title: 'Discord', host: 'evil.example' }]]);
  assert.deepStrictEqual(m.describePermissions({ ...empty, panel: { url: 'https://chat.example.com/', title: '' } }),
    [['Aprire il pannello {title} ({host})', { title: 'chat.example.com', host: 'chat.example.com' }]]);
  assert.deepStrictEqual(m.describePermissions({ ...empty, panel: { url: 'not a url', title: 'X' } }),
    [['Aprire il pannello {title} ({host})', { title: 'X', host: 'not a url' }]]);
});

test('samePermissions: equal sets in any order, any difference counts', () => {
  const a = { notify: true, files: ['C:\\A', 'C:\\B'], launch: ['exe'], panel: { url: 'https://x.com', title: 'X' } };
  assert.strictEqual(m.samePermissions(a, { launch: ['exe'], files: ['C:\\B', 'C:\\A'], notify: true, panel: { url: 'https://x.com', title: 'X' } }), true);
  assert.strictEqual(m.samePermissions(a, m.normalizePermissions(a)), true);
  assert.strictEqual(m.samePermissions(a, { ...a, files: ['C:\\A', 'C:\\B', 'C:\\C'] }), false);
  assert.strictEqual(m.samePermissions(a, { ...a, notify: false }), false);
  assert.strictEqual(m.samePermissions(a, { ...a, panel: { url: 'https://y.com', title: 'X' } }), false);
  assert.strictEqual(m.samePermissions(a, { ...a, launch: [] }), false);
  assert.strictEqual(m.samePermissions(null, {}), true);
  assert.strictEqual(m.samePermissions(null, undefined), true);
});
