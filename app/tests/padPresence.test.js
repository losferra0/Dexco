const test = require('node:test');
const assert = require('node:assert');
const { presence } = require('../src/main/gamepad');
const { tracker } = require('../src/main/display');
const { isPad, instanceId } = require('../src/main/btPads');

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
  assert.equal(d.dark(), true); assert.equal(d.warmup(), 4000);
  d.on(); d.on(); now += 500;
  assert.equal(d.dark(), true); assert.equal(d.warmup(), 3500);
  now += 14500;
  assert.equal(d.dark(), false); assert.equal(d.warmup(), 0);
});

test('Bluetooth pads: PlayStation, Switch and Low Energy ones count; XInput, USB and other devices do not', () => {
  const bt = (more, usage = 5, id = '1124') => isPad({ page: 1, usage, name: `\\\\?\\HID#{0000${id}-0000-1000-8000-00805f9b34fb}_${more}#9&1f&0&0000#{4d1e55b2-f16f-11cf-88cb-001111000030}` });
  assert.ok(bt('VID&0002054c_PID&0ce6')); // DualSense
  assert.ok(bt('VID&0002057e_PID&2009', 4)); // Switch Pro
  assert.ok(bt('Dev_VID&022dc8_PID&6012_REV&0001_e417d8', 5, '1812')); // Low Energy
  assert.ok(!bt('VID&0002045e_PID&02fd&IG_00')); // Xbox: XInput's
  assert.ok(!bt('VID&0002046d_PID&b342', 6)); // keyboard
  assert.ok(!isPad({ page: 1, usage: 4, name: '\\\\?\\HID#VID_1234&PID_BEAD#1&2&0&0000#{4d1e55b2-f16f-11cf-88cb-001111000030}' })); // virtual joystick
  assert.equal(instanceId('\\\\?\\HID#{00001124-0000-1000-8000-00805f9b34fb}_VID&0002054c_PID&0ce6#9&1f&0&0000#{4d1e55b2-f16f-11cf-88cb-001111000030}'), 'HID\\{00001124-0000-1000-8000-00805f9b34fb}_VID&0002054c_PID&0ce6\\9&1f&0&0000');
});
