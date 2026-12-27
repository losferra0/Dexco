const test = require('node:test');
const assert = require('node:assert');
const features = require('../src/main/features');

test('a feature is loaded only once installed, follows the session, and stops when removed', () => {
  const log = [];
  let settings = { features: {} };
  const ctx = { getSettings: () => settings, saveSettings: (p) => { settings = { ...settings, ...p }; } };
  const mod = { start: () => log.push('start'), stop: () => log.push('stop'), session: (s) => log.push(s && s.game) };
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
  assert.deepStrictEqual(log, ['load', 'start', 'g', 'stop']);
  assert.deepStrictEqual(settings.features, { x: false });
});
