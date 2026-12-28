const test = require('node:test');
const assert = require('node:assert');
const { presence } = require('../src/main/gamepad');
const { tracker } = require('../src/main/display');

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

test('presence: after sleep, a pad that was there counts as new; one that was not stays gone', () => {
  const log = [];
  const feed = presence((on) => log.push(on));
  feed(true, 0); feed.slept(); feed(true, 90000); feed(true, 90300);
  assert.deepStrictEqual(log, [true]);
  feed.slept(); feed(false, 200000); feed(false, 201500); // docked meanwhile
  assert.deepStrictEqual(log, [true, false]);
  feed.slept(); feed(false, 300000); feed(false, 305000);
  assert.deepStrictEqual(log, [true, false]);
});

test('display: dark while off and just after, with time for the monitor to warm up', () => {
  let now = 1e6;
  const d = tracker(() => now);
  d.on(); // Windows reports the state at start: not a change
  assert.equal(d.dark(), false);
  d.off(); now += 60000;
  assert.equal(d.dark(), true); assert.equal(d.warmup(), 2000);
  d.on(); d.on(); now += 500;
  assert.equal(d.dark(), true); assert.equal(d.warmup(), 1500);
  now += 14500;
  assert.equal(d.dark(), false); assert.equal(d.warmup(), 0);
});
