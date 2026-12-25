const test = require('node:test');
const assert = require('node:assert');
const { followWindow } = require('../src/main/running');

// One step per poll: `timeline[i]` is what the desktop shows. focus() succeeds unless `refuse`.
async function run(timeline, { refuse = false } = {}) {
  let i = 0;
  const log = [];
  await followWindow({
    look: async () => ({ id: null, front: false, ...timeline[i] }),
    focus: async () => { log.push(`focus ${timeline[i].id} @${i}`); return !refuse; },
    minimize: () => log.push(`minimize @${i}`),
    ours: () => !!timeline[i].ours,
    busy: () => !!timeline[i].busy,
    active: () => i < timeline.length,
    pause: async () => { i++; },
  });
  return log;
}

test('followWindow: the real window opens long after the first process: focused when it appears', async () => {
  const log = await run([...Array(20).fill({ ours: true }), { id: 'game' }, { id: 'game', front: true }]);
  assert.deepStrictEqual(log, ['minimize @0', 'focus game @20']);
});

test('followWindow: a window that replaces the splash is focused too', async () => {
  const log = await run([{ id: 'splash', front: true }, { id: 'game' }, { id: 'game', front: true }]);
  assert.deepStrictEqual(log, ['focus game @1']);
});

test('followWindow: after the game was in front, Alt+Tab to another program is respected, our launcher is not', async () => {
  const log = await run([{ id: 'g', front: true }, { id: 'g' }, { id: 'g' }, { id: 'g', ours: true }]);
  assert.deepStrictEqual(log, ['focus g @3']);
});

test('followWindow: never steals the focus from the open overlay', async () => {
  assert.deepStrictEqual(await run([{ id: 'g', busy: true }, { id: 'g', busy: true }]), []);
});

test('followWindow: when Windows refuses, the launcher is minimized and the tries are limited', async () => {
  const log = await run(Array(30).fill({ id: 'g' }), { refuse: true });
  assert.strictEqual(log.filter((x) => x.startsWith('minimize')).length, 10);
});
