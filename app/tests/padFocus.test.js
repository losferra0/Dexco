'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8').replace(/\r\n/g, '\n');
const code = src.match(/const BTN = [\s\S]*?\nfunction poll\([\s\S]*?\n}\n/)[0];

test('pad: a button already pressed when the window gets the focus does nothing until it is pressed again', () => {
  const acts = [], buttons = [{ pressed: false }], on = {};
  let focus = true;
  const poll = new Function('window', 'document', 'navigator', 'requestAnimationFrame', 'body', 'st', 'setInput', 'act', `${code} return poll;`)(
    { addEventListener: (name, f) => { on[name] = f; } }, { hasFocus: () => focus }, { getGamepads: () => [{ id: '', buttons, axes: [] }] },
    () => {}, { dataset: {} }, { settings: {} }, () => {}, (a) => acts.push(a));
  const press = (down) => { buttons[0].pressed = down; poll(0); };
  press(false); press(true); press(false);
  assert.deepEqual(acts, ['ok']);
  // The game covers the window: no poll runs. A picks "Libreria" in the in-game menu and is still down when the focus is back.
  focus = false; on.blur(); focus = true;
  press(true); press(true); press(false);
  assert.deepEqual(acts, ['ok']);
  press(true);
  assert.deepEqual(acts, ['ok', 'ok']);
});
