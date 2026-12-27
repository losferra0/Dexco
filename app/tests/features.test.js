const test = require('node:test');
const assert = require('node:assert');
const features = require('../src/main/features');

test('updating keeps the features that were built in; a new install starts without them', () => {
  assert.strictEqual(features.inherited({ settings: null, games: null, epic: false, medal: true }), null);
  assert.deepStrictEqual(features.inherited({ settings: null, games: [{ source: 'epic' }], epic: false, medal: false }), { medal: false, breaks: true, paddesk: true, epic: true });
  assert.deepStrictEqual(features.inherited({ settings: { remind: false, padDesktop: false }, games: [], epic: false, medal: true }), { medal: true, breaks: false, paddesk: false, epic: false });
});
test('a feature is loaded only once installed, follows the session, and stops when removed', () => {
  const log = [];
  let settings = { features: {} };
  const ctx = { getSettings: () => settings, saveSettings: (p) => { settings = { ...settings, ...p }; } };
  const mod = { start: () => log.push('start'), stop: () => log.push('stop'), removed: () => log.push('removed'), session: (s) => log.push(s && s.game) };
  features.init(ctx, [{ id: 'x', name: 'X', desc: '', asks: [], load: () => { log.push('load'); return mod; } }]);
  features.session({ game: 'g' });
  assert.deepStrictEqual(log, []);
  assert.strictEqual(features.list()[0].installed, false);
  features.set('unknown', true);
  assert.deepStrictEqual(settings.features, {});
  features.set('x', true);
  assert.deepStrictEqual(log, ['load', 'start', 'g']); // installed while a game runs
  assert.strictEqual(features.list()[0].installed, true);
  features.set('x', false);
  features.session(null);
  assert.deepStrictEqual(log, ['load', 'start', 'g', 'stop', 'removed']);
  assert.deepStrictEqual(settings.features, { x: false });
  features.set('x', true);
  features.stopAll(); // Dexco closes: nothing is removed
  assert.deepStrictEqual(log.slice(5), ['load', 'start', null, 'stop']);
});
