'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8').replace(/\r\n/g, '\n');
const code = src.match(/const editable = .*\n/)[0] + ['rowAct', 'settingsAct'].map((f) => src.match(new RegExp(`function ${f}\\([\\s\\S]*?\\n}\\n`))[0]).join('');

function settings() {
  const o = { sset: { cat: 0, row: 0, pane: 'rows', edit: false }, closed: 0 };
  const choice = { type: 'choice', value: 'a', options: [['a'], ['b'], ['c']], set: (v) => { choice.value = v; } };
  const toggle = { type: 'toggle', on: false, set: (v) => { toggle.on = v; } };
  const none = () => {};
  const act = new Function('sset', 'st', '$', 'sfx', 'markSettings', 'drawSettings', 'closeSettings', 'clamp', `${code} return settingsAct;`)(
    o.sset, { rows: [choice, toggle] }, () => ({ children: [1, 2, 3] }), none, none, none, () => { o.closed++; }, (i, n) => Math.max(0, Math.min(n - 1, i)));
  return Object.assign(o, { choice, toggle, press: (...a) => a.forEach(act) });
}

test('settings: the directions only move until ok selects the option', () => {
  const s = settings();
  s.press('right'); assert.equal(s.choice.value, 'a');
  s.press('left'); assert.equal(s.choice.value, 'a'); assert.equal(s.sset.pane, 'cats');
  s.press('right', 'down', 'left'); assert.equal(s.toggle.on, false); assert.equal(s.sset.pane, 'cats');
  s.press('right', 'ok'); assert.equal(s.toggle.on, true);
});

test('settings: a selected option changes with left and right, until ok or back', () => {
  for (const end of ['ok', 'back']) {
    const s = settings();
    s.press('ok'); assert.equal(s.choice.value, 'a');
    s.press('right', 'right', 'left', 'down'); assert.equal(s.choice.value, 'b'); assert.equal(s.sset.row, 0);
    s.press(end); assert.equal(s.closed, 0);
    s.press('left'); assert.equal(s.choice.value, 'b'); assert.equal(s.sset.pane, 'cats');
    s.press('back'); assert.equal(s.closed, 1);
  }
  const s = settings();
  s.press('ok', 'nextTab', 'right'); assert.equal(s.choice.value, 'a');
});
