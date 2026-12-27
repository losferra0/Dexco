const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');
const load = Module._load;
Module._load = (id, ...a) => (id === 'electron' ? {} : load(id, ...a));
const { isBright } = require('../src/main/palette');
Module._load = load;

const art = (at) => { const px = Buffer.alloc(24 * 24 * 4); for (let i = 0; i < 24 * 24; i++) px.fill(at(i % 24, Math.floor(i / 24)), i * 4, i * 4 + 4); return px; };

test('art counts as bright only where the clock or the title are', () => {
  assert.equal(isBright(art(() => 20)), false);
  assert.equal(isBright(art(() => 230)), true);
  assert.equal(isBright(art((x, y) => (x >= 12 && y < 5 ? 230 : 20))), true); // sky behind the clock
  assert.equal(isBright(art((x, y) => (x < 9 && y >= 10 && y < 18 ? 230 : 20))), true); // snow behind the title
  assert.equal(isBright(art((x, y) => (x >= 12 && y >= 10 ? 230 : 20))), false); // light where nothing is written
});
