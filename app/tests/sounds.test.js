'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, '..', 'src', 'renderer');
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
const SOUNDS = new Function(`${read('sounds.js').match(/const SOUNDS = \{[\s\S]*?\n\};/)[0]} return SOUNDS;`)();

test('every sound has its files, and nothing else is shipped', () => {
  const files = Object.entries(SOUNDS).flatMap(([k, n]) => (n > 1 ? Array.from({ length: n }, (_, i) => `${k}${i + 1}.ogg`) : [`${k}.ogg`]));
  assert.deepEqual(fs.readdirSync(path.join(dir, 'sounds')).filter((f) => f.endsWith('.ogg')).sort(), files.sort());
});

test('every sfx() names a sound that exists, and every sound is used', () => {
  const used = new Set(['error', 'shot', 'clip']); // sent by extensions/clips/main.js with the notification
  for (const f of ['app.js', 'clips.js', 'overlay.js', 'notify.js', '../../extensions/clips/editor.js']) {
    for (const line of read(f).split('\n')) {
      if (!/\bsfx\(|\btoast\(/.test(line)) continue;
      for (const [, args] of line.matchAll(/\bsfx\((.*?)\);/g)) for (const [, n] of args.replace(/=== '\w+'/g, '').matchAll(/'(\w+)'/g)) used.add(n);
      for (const [, n] of line.matchAll(/\), '(\w+)'\);/g)) used.add(n);
    }
  }
  assert.deepEqual([...used].sort(), Object.keys(SOUNDS).sort());
});
