'use strict';
// The PC goes to sleep while Dexco is open: the time it sleeps must not count for anything.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const read = (...p) => fs.readFileSync(path.join(__dirname, '..', 'src', 'main', ...p), 'utf8').replace(/\r\n/g, '\n');
const MIN = 60000;

test('asleep: not time played, and the features stop meanwhile', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  const code = read('main.js').match(/function tellFeatures\(\)[\s\S]*?\nfunction woke\(\)[\s\S]*?\n}\n/)[0];
  const told = [], session = { game: 'g', started: 10 * MIN };
  const { slept, woke } = new Function('features', 'session', 'SMOKE', `${code} return { slept, woke };`)({ session: (s) => told.push(s && s.started) }, session, false);
  t.mock.timers.setTime(30 * MIN); slept();
  t.mock.timers.setTime(500 * MIN); slept(); woke();
  assert.equal((Date.now() - session.started) / MIN, 20);
  woke(); // Windows may say it twice
  assert.equal((Date.now() - session.started) / MIN, 20);
  assert.deepEqual(told, [null, null, 480 * MIN, 480 * MIN]);
});

test('updates: the check at start is asked again until it can be read, less and less often', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const code = read('updater.js').match(/async function checkAtStart[\s\S]*?\n}\n/)[0];
  let asked = 0;
  const checkAtStart = new Function('check', `${code} return checkAtStart;`)(async () => ++asked === 3);
  const later = async (ms) => { t.mock.timers.tick(ms); await new Promise((r) => setImmediate(r)); };
  await checkAtStart(); assert.equal(asked, 1);
  await later(MIN); assert.equal(asked, 2);
  await later(MIN); assert.equal(asked, 2);
  await later(MIN); assert.equal(asked, 3);
  await later(600 * MIN); assert.equal(asked, 3);
});
