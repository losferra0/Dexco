const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ownedGames } = require('../src/main/libraries/steam')._test;

const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
const z = (s) => Buffer.from(s + '\0');
const KEYS = ['appinfo', 'common', 'type', 'name'];
// Binary KeyValues with keys as indexes into KEYS.
const vdf = (type, name) => Buffer.concat([
  Buffer.from([0]), u32(0), Buffer.from([0]), u32(1),
  Buffer.from([1]), u32(2), z(type), Buffer.from([1]), u32(3), z(name), Buffer.from([8, 8, 8]),
]);

function steamDir(appids) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dexco-steam-'));
  fs.mkdirSync(path.join(root, 'appcache', 'appinfo'), { recursive: true });
  const ids = appids.flatMap((a, i) => [Buffer.from([2]), z(String(i)), u32(a)]);
  fs.writeFileSync(path.join(root, 'appcache', 'packageinfo.vdf'), Buffer.concat([
    u32(0x06565528), u32(1), u32(7), Buffer.alloc(32),
    Buffer.from([0]), z('7'), Buffer.from([0]), z('appids'), ...ids, Buffer.from([8, 8, 8]), u32(0xffffffff),
  ]));
  return root;
}
// Format v42; `tail` is the variable end of an index entry (countries, additional content).
function shard(apps) {
  const index = [], data = [];
  let off = 0;
  for (const [id, type, name, tail = 0] of apps) {
    const d = Buffer.concat([Buffer.alloc(20), vdf(type, name)]);
    index.push(u32(id), u32(off), u32(d.length), u32(60 + tail), Buffer.alloc(60 + tail));
    data.push(d); off += d.length;
  }
  const ix = Buffer.concat(index), st = Buffer.concat(KEYS.map(z));
  const head = [0x0756442a, 1, 0, 256, apps.length, ix.length, KEYS.length, st.length, off, 0, 0].map(u32);
  return Buffer.concat([...head, ix, st, ...data]);
}
function single(apps) {
  const body = Buffer.concat([...apps.flatMap(([id, type, name]) => { const v = vdf(type, name); return [u32(id), u32(60 + v.length), Buffer.alloc(60), v]; }), u32(0)]);
  return Buffer.concat([u32(0x07564429), u32(1), u32(16 + body.length), u32(0), body, u32(KEYS.length), ...KEYS.map(z)]);
}

test('ownedGames: sharded appinfo, only owned games, a broken shard does not hide the others', (t) => {
  t.mock.method(console, 'error', () => {});
  const root = steamDir([10, 20, 30, 50]);
  const f = (n) => path.join(root, 'appcache', 'appinfo', n);
  fs.writeFileSync(f('appinfo_00.vdf'), shard([[10, 'Game', 'Alpha', 9], [20, 'Tool', 'Editor'], [40, 'Game', 'Not owned'], [50, 'game', 'Beta']]));
  fs.writeFileSync(f('appinfo_0a.vdf'), Buffer.from('half written'));
  fs.writeFileSync(f('appinfo_ff.vdf'), shard([[30, 'game', 'Gamma']]));
  assert.deepEqual(ownedGames(root), [{ appid: '10', name: 'Alpha' }, { appid: '50', name: 'Beta' }, { appid: '30', name: 'Gamma' }]);
});

test('ownedGames: single appinfo.vdf of older clients', () => {
  const root = steamDir([10, 20]);
  fs.writeFileSync(path.join(root, 'appcache', 'appinfo.vdf'), single([[10, 'game', 'Alpha'], [20, 'Tool', 'Editor'], [40, 'Game', 'Not owned']]));
  assert.deepEqual(ownedGames(root), [{ appid: '10', name: 'Alpha' }]);
});
