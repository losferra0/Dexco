'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { lockWindow } = require('../src/main/lockWindow');

test('lockWindow: only a reload of the same page, no new windows', () => {
  let open, navigate;
  const page = 'file:///C:/Dexco/index.html';
  lockWindow({ webContents: { getURL: () => page, setWindowOpenHandler: (h) => { open = h; }, on: (ev, h) => { if (ev === 'will-navigate') navigate = h; } } });
  const blocked = (url) => { let b = false; navigate({ url, preventDefault() { b = true; } }); return b; };
  assert.strictEqual(blocked(page), false);
  assert.strictEqual(blocked('file:///C:/Users/x/Downloads/evil.html'), true);
  assert.strictEqual(blocked('https://example.com/'), true);
  assert.deepStrictEqual(open({ url: page }), { action: 'deny' });
});
