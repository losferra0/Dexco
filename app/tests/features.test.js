const test = require('node:test');
const assert = require('node:assert');
const features = require('../src/main/features');

test('updating keeps the features that were built in; a new install starts without them', () => {
  assert.strictEqual(features.inherited({ settings: null, games: null, epic: false, medal: true }), null);
  assert.deepStrictEqual(features.inherited({ settings: null, games: [{ source: 'epic' }], epic: false, medal: false }), { medal: false, breaks: true, paddesk: true, epic: true });
  assert.deepStrictEqual(features.inherited({ settings: { remind: false, padDesktop: false }, games: [], epic: false, medal: true }), { medal: true, breaks: false, paddesk: false, epic: false });
});

function setup(on = {}, ready = []) {
  const log = [], files = new Set(ready);
  let settings = { features: on };
  const mod = { start: () => log.push('start'), stop: () => log.push('stop'), removed: () => log.push('removed'), session: (s) => log.push(s && s.game), presence: (c) => log.push('pad ' + c) };
  const ctx = {
    fail: false, log, settings: () => settings.features,
    getSettings: () => settings, saveSettings: (p) => { settings = { ...settings, ...p }; },
    files: {
      sweep: (keep) => { for (const id of [...files]) if (!keep(id)) files.delete(id); }, ready: (id) => files.has(id), dir: (id) => '/' + id,
      download: async (id) => { if (ctx.fail) throw new Error('offline'); log.push('download'); files.add(id); }, load: () => { log.push('load'); return mod; }, remove: (id) => { log.push('delete'); files.delete(id); },
    },
    forget: (f) => log.push('forget ' + f), changed: () => log.push('changed'),
  };
  return ctx;
}
const X = [{ id: 'x', name: 'X', desc: '', asks: [], data: 'x.json' }];
const row = () => { const { installed, pending } = features.list()[0]; return { installed, pending }; };

test('installing downloads the files, removing deletes them; the feature follows the session', async () => {
  const c = setup(), { log } = c;
  await features.init(c, X);
  features.session({ game: 'g' });
  assert.deepStrictEqual(log, []);
  await features.set('unknown', true);
  assert.deepStrictEqual(c.settings(), {});
  await features.set('x', true);
  assert.deepStrictEqual(log, ['download', 'load', 'start', 'g']); // installed while a game runs
  assert.deepStrictEqual(row(), { installed: true, pending: false });
  features.presence(true);
  await features.set('x', false);
  features.session(null);
  assert.deepStrictEqual(log.slice(4), ['pad true', 'stop', 'removed', 'forget x.json', 'delete']);
  assert.deepStrictEqual(c.settings(), { x: false });
  await features.set('x', true);
  features.stopAll(); // Dexco closes: nothing is removed
  assert.deepStrictEqual(log.slice(9), ['download', 'load', 'start', null, 'stop']);
});
test('a failed download installs nothing', async () => {
  const c = setup();
  await features.init(c, X);
  c.fail = true;
  await assert.rejects(features.set('x', true), /offline/);
  assert.deepStrictEqual(c.settings(), {});
  c.fail = false;
  await features.set('x', true); // and the next try works
  assert.deepStrictEqual(row(), { installed: true, pending: false });
  features.stopAll();
});
test('at start: files already there start at once; after an update they are downloaded, again and again if offline', async (t) => {
  let c = setup({ x: true }, ['x', 'old']);
  const done = features.init(c, X);
  assert.deepStrictEqual(c.log.slice(0, 2), ['load', 'start']);
  assert.strictEqual(c.files.ready('old'), false);
  await done;
  assert.ok(!c.log.includes('changed'));
  features.stopAll();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  c = setup({ x: true });
  c.fail = true;
  await features.init(c, X);
  assert.deepStrictEqual(row(), { installed: false, pending: true });
  c.fail = false;
  t.mock.timers.tick(15000);
  await new Promise((r) => setImmediate(r));
  assert.deepStrictEqual(row(), { installed: true, pending: false });
  assert.strictEqual(c.log.at(-1), 'changed');
  features.stopAll();
});
test('an installed feature whose files never arrived can be removed too', async () => {
  const c = setup({ x: true });
  c.fail = true;
  await features.init(c, X);
  await features.set('x', false);
  assert.deepStrictEqual(c.log, ['forget x.json', 'delete']);
  features.stopAll();
});
