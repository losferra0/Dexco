const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const features = require('../src/main/features');
const { store, online, sha256 } = require('../src/main/extensions');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dexco-ext-'));

test('extensions.json matches app/extensions (after a change there: npm run extensions)', () => {
  const real = require('../build/extensions').hashes();
  assert.deepStrictEqual(require('../src/main/extensions.json'), real);
  features.init({ getSettings: () => ({}), files: { sweep() {} } });
  assert.deepStrictEqual(features.list().map((f) => f.id).sort(), Object.keys(real).sort());
});
test('the extensions stay out of the installer', () => {
  assert.deepStrictEqual(require('../package.json').build.files, ['src/**/*', 'package.json']);
  assert.ok(!fs.existsSync(path.join(__dirname, '..', 'src', 'extensions')));
});

const MAIN = 'module.exports = { n: require("./b/part.js") };';
const good = { 'main.js': MAIN, 'b/part.js': 'module.exports = 1;' };
const hashes = { x: Object.fromEntries(Object.entries(good).map(([k, v]) => [k, sha256(v)])) };

test('downloaded, checked, loaded, deleted, downloaded again', async () => {
  const root = tmp(), asked = [];
  const s = store({ root, hashes, read: async (_id, f) => { asked.push(f); return Buffer.from(good[f]); } });
  assert.strictEqual(s.ready('x'), false);
  await s.download('x');
  assert.strictEqual(s.ready('x'), true);
  const first = s.load('x');
  assert.strictEqual(first.n, 1);
  fs.writeFileSync(path.join(s.dir('x'), 'b', 'part.js'), 'changed');
  assert.strictEqual(s.ready('x'), false);
  asked.length = 0;
  await s.download('x');
  assert.deepStrictEqual(asked, ['b/part.js']); // only what differs
  s.remove('x');
  assert.deepStrictEqual(fs.readdirSync(root), []);
  await s.download('x');
  assert.notStrictEqual(s.load('x'), first); // the new files, not the old ones kept in memory
  s.sweep(() => false);
  assert.deepStrictEqual(fs.readdirSync(root), []);
});
test('a wrong file, or a download that stops halfway, leaves nothing behind', async () => {
  const root = tmp();
  await assert.rejects(store({ root, hashes, read: async (_id, f) => Buffer.from(f === 'main.js' ? MAIN : 'evil') }).download('x'), /not the file/);
  await assert.rejects(store({ root, hashes, read: async (_id, f) => { if (f !== 'main.js') throw new Error('offline'); return Buffer.from(MAIN); } }).download('x'), /offline/);
  assert.deepStrictEqual(fs.readdirSync(root), []);
});
test('online: the address of this version, and an error when the file is not there', async () => {
  let url;
  const read = online(async (u) => { url = u; return { ok: true, arrayBuffer: async () => new TextEncoder().encode('hi').buffer }; }, '1.2.3');
  assert.strictEqual(String(await read('clips', 'main.js')), 'hi');
  assert.strictEqual(url, 'https://raw.githubusercontent.com/losferra0/Dexco/v1.2.3/app/extensions/clips/main.js');
  await assert.rejects(online(async () => ({ ok: false, status: 404 }), '1.2.3')('clips', 'main.js'), /404/);
  let n = 0;
  const busy = (upTo) => online(async () => (++n <= upTo ? { ok: false, status: 503 } : { ok: true, arrayBuffer: async () => new ArrayBuffer(2) }), '1.2.3', 3, 1)('clips', 'main.js');
  assert.strictEqual((await busy(2)).length, 2); // busy twice, then fine
  n = 0;
  await assert.rejects(busy(9), /503/);
  assert.strictEqual(n, 3);
});
test('break reminder: at the first time, then again, not for the time before it was installed', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1e12 });
  const said = [], m = require('../extensions/breaks/main');
  let every = { remindFirst: 60, remindEvery: 30 };
  const ctx = { t: (k, v) => k.replace(/\{(\w+)\}/g, (_, x) => v[x]), getSettings: () => every, notify: (_g, n) => said.push(n.title) };
  m.start(ctx);
  const s = { game: {}, started: Date.now(), paused: false };
  m.session(s);
  t.mock.timers.tick(61 * 60000);
  m.session({ ...s, paused: true }); // the time goes on
  t.mock.timers.tick(30 * 60000);
  assert.deepStrictEqual(said, ['Stai giocando da 1 ora', 'Stai giocando da 1 ora e 30 min']);
  m.session(null);
  t.mock.timers.tick(600 * 60000);
  assert.strictEqual(said.length, 2);
  m.session({ game: {}, started: Date.now() - 100 * 60000 });
  t.mock.timers.tick(10000);
  assert.strictEqual(said.length, 2);
  every = { remindFirst: 240, remindEvery: 30 };
  m.settings({ remindFirst: 240 }); // changed while playing: counts at once
  t.mock.timers.tick(60 * 60000);
  assert.strictEqual(said.length, 2);
  t.mock.timers.setTime(Date.now() + 600 * 60000); // the clock jumps: one reminder, not one for each missed
  t.mock.timers.tick(60000);
  assert.strictEqual(said.length, 3);
  m.stop();
});
