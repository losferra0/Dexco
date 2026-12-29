const test = require('node:test');
const assert = require('node:assert');
const { takeFront } = require('../src/main/running');

// `kept[i]`: whether the launcher is still in front after the i-th try (the last one repeats).
async function run(kept, { refuse = false, active = () => true } = {}) {
  let i = 0;
  const ok = await takeFront({ focus: async () => !refuse, stolen: async () => !kept[Math.min(i++, kept.length - 1)], active: () => active(i), pause: async () => {} });
  return [ok, i];
}

test('takeFront: done once it kept the front twice in a row', async () => assert.deepStrictEqual(await run([true]), [true, 2]));
test('takeFront: a game that takes the front back is answered', async () => assert.deepStrictEqual(await run([true, false, false, true]), [true, 5]));
test('takeFront: a game that always takes it back: gives up', async () => assert.deepStrictEqual(await run([false]), [false, 10]));
test('takeFront: Windows refuses every time: gives up', async () => assert.strictEqual((await run([true], { refuse: true }))[0], false));
test('takeFront: stops when the player resumes the game', async () => assert.deepStrictEqual(await run([false], { active: (i) => i < 2 }), [false, 2]));
