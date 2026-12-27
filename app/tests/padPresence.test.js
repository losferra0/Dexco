const test = require('node:test');
const assert = require('node:assert');
const { presence } = require('../src/main/gamepad');

// steps: [time in ms, a pad is connected]
function run(steps) {
  const log = [];
  const feed = presence((on) => log.push(on), { on: 300, off: 1500 });
  for (const [now, connected] of steps) feed(connected, now);
  return log;
}

test('presence: what is there at start is not a change', () => {
  assert.deepStrictEqual(run([[0, false], [9000, false]]), []);
  assert.deepStrictEqual(run([[0, true], [9000, true]]), []);
});

test('presence: docked, then picked up: one change each', () => {
  assert.deepStrictEqual(run([[0, true], [100, false], [1599, false], [1600, false], [5000, false], [6000, true], [6299, true], [6300, true], [9000, true]]), [false, true]);
});

test('presence: a short drop-out is ignored', () => {
  assert.deepStrictEqual(run([[0, true], [100, false], [1500, false], [1510, true], [1600, false], [3000, false], [3010, true], [9000, true]]), []);
});
