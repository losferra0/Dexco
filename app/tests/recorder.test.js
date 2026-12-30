const test = require('node:test');
const assert = require('node:assert');
const { cut } = require('../extensions/clips/recorder.js');

// 60 fps with a key frame every half second, sound from `from` on, for `ms`.
const video = (ms) => Array.from({ length: Math.floor(ms * 60 / 1000) }, (_, i) => ({ ts: i * 1000 / 60, key: i % 30 === 0, data: i }));
const sound = (from, ms) => Array.from({ length: Math.floor((ms - from) * 48 / 1024) }, (_, i) => ({ ts: from + i * 1024 / 48, data: i }));

test('cut: the last seconds, from a key frame, all tracks together', () => {
  const a = sound(0, 60000);
  const c = cut(video(60000), [a, a, a, a], [0, 59000, -Infinity, 10000], 59990, 30000);
  assert.equal(c.samples[0].key, true);
  const len = c.samples.reduce((n, s) => n + s.dur, 0) / 90000;
  assert.ok(len >= 30 && len <= 30.6, `${len} s`);
  assert.deepEqual(c.tracks.map((x) => x.name), ['Mix', 'Game']); // Discord never heard, microphone silent since before the clip
  for (const x of c.tracks) assert.ok(Math.abs(x.samples.length * 1024 / 48000 - len) < 0.05);
});
test('cut: a session shorter than the clip, sound that starts late, nothing yet', () => {
  const c = cut(video(8000), [sound(700, 8000)], [0], 7990, 30000);
  assert.equal(c.samples[0].data, 60); // first key frame after the sound began
  assert.equal(cut([], [[]], [0], 100, 30000), null);
});
test('cut: a picture still for minutes, with only the last sound kept', () => {
  const c = cut(video(1010), [sound(568000, 600000)], [0], 600000, 30000); // two key frames, then nothing new for ten minutes
  assert.equal(c.samples[0].data, 30);
  const len = c.samples.reduce((n, s) => n + s.dur, 0) / 90000;
  assert.ok(Math.abs(len - 30.5) < 0.01, `${len} s`);
  assert.ok(Math.abs(c.tracks[0].samples.length * 1024 / 48000 - len) < 0.05);
});
