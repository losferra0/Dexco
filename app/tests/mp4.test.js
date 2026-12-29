const test = require('node:test');
const assert = require('node:assert');
const { mux, demux } = require('../extensions/clips/mp4.js');

const bytes = (n, v) => new Uint8Array(n).fill(v);
const tracks = () => [
  { kind: 'video', name: 'Video', scale: 90000, desc: bytes(44, 7), width: 1920, height: 1080,
    samples: Array.from({ length: 100 }, (_, i) => ({ data: bytes(50 + i, i), dur: i % 3 ? 1500 : 1600, key: i % 30 === 0 })) },
  ...['Mix', 'Game', 'Microphone'].map((name, k) => ({ kind: 'audio', name, scale: 48000, desc: Uint8Array.of(0x11, 0x90, k),
    samples: Array.from({ length: 80 }, (_, i) => ({ data: bytes(20 + i % 5, 200 + k), dur: 1024, key: true })) })),
];

test('what mux writes, demux reads back', () => {
  const src = tracks(), out = demux(new Uint8Array(Buffer.concat(mux(src))));
  assert.deepStrictEqual(out.map((t) => t.name), ['Video', 'Mix', 'Game', 'Microphone']);
  out.forEach((t, k) => {
    assert.deepStrictEqual(Buffer.from(t.desc), Buffer.from(src[k].desc));
    assert.strictEqual(t.samples.length, src[k].samples.length);
    let ts = 0;
    t.samples.forEach((s, i) => {
      const o = src[k].samples[i];
      assert.ok(Buffer.from(s.data).equals(Buffer.from(o.data)), `${t.name} sample ${i}`);
      assert.deepStrictEqual([s.dur, s.key, s.ts], [o.dur, o.key, ts]);
      ts += o.dur;
    });
  });
  assert.deepStrictEqual([out[0].width, out[0].height], [1920, 1080]);
});

test('a file cut short or not ours is refused', () => {
  const file = new Uint8Array(Buffer.concat(mux(tracks())));
  assert.throws(() => demux(file.subarray(0, file.length - 100)));
  assert.throws(() => demux(bytes(500, 1)));
});
