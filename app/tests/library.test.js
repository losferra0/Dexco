'use strict';
// What the stores leave on the PC, read for the library.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const load = Module._load;
const net = {};
const app = { getPath: () => os.tmpdir() };
const nativeImage = { createFromBuffer: () => ({ isEmpty: () => false, resize: () => ({ toBitmap: () => Buffer.alloc(24 * 24 * 4) }) }) };
Module._load = (id, ...a) => (id === 'electron' ? { net, app, nativeImage } : load(id, ...a));
const { findAppId } = require('../src/main/artwork')._test;
const { palette } = require('../src/main/palette');
Module._load = load;
const { readInstallerData } = require('../src/main/libraries/ea')._test;
const { readGame, publisherId } = require('../src/main/libraries/xbox')._test;
const { achievementList } = require('../src/main/libraries/steam')._test;
const { setLang } = require('../src/renderer/i18n.js');

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dexco-lib-'));

test('EA: title, exe and arguments with XML entities', () => {
  const dir = temp();
  fs.mkdirSync(path.join(dir, '__Installer'));
  fs.writeFileSync(path.join(dir, '__Installer', 'installerdata.xml'), '<gameTitle locale="en_US">Command &amp; Conquer&#8482;</gameTitle><launcher><filePath>[HKLM]C&amp;C.exe</filePath><parameters>-a &quot;b&quot;</parameters></launcher>');
  const d = readInstallerData(dir);
  assert.equal(d.title, 'Command & Conquer™');
  assert.equal(d.exe, path.join(dir, 'C&C.exe'));
  assert.equal(d.args, '-a "b"');
});

test('Xbox: the package name comes from the publisher as Windows knows it', () => {
  const dir = temp();
  fs.mkdirSync(path.join(dir, 'Content'));
  fs.writeFileSync(path.join(dir, 'Content', 'MicrosoftGame.config'), '<Game><Identity Name="A.B" Publisher="CN=Tom &amp; Co"/><ShellVisuals DefaultDisplayName="Tom &amp; Co: the game"/></Game>');
  const g = readGame(dir);
  assert.equal(g.title, 'Tom & Co: the game');
  assert.ok(g.launch.args[0].includes(`A.B_${publisherId('CN=Tom & Co')}!`));
});

test('artwork: a title in another alphabet only matches itself', async () => {
  net.fetch = async () => ({ ok: true, json: async () => ({ items: [{ type: 'app', id: 1, name: '黒い砂漠' }, { type: 'app', id: 2, name: '原神' }] }) });
  assert.equal(await findAppId('原神'), '2');
  assert.equal(await findAppId('崩壊'), null);
  assert.equal(await findAppId('™'), null);
});

test('palette: a lookup that failed is made again', async () => {
  net.fetch = async () => { throw new Error('offline'); };
  assert.equal(await palette('https://x/a.jpg'), null);
  net.fetch = async () => ({ arrayBuffer: async () => new ArrayBuffer(1) });
  assert.ok(await palette('https://x/a.jpg'));
});

test('registry: a folder name with any letter', { skip: process.platform !== 'win32' && 'Windows only' }, async () => {
  const { execFileSync } = require('child_process');
  const { regQuery } = require('../src/main/reg');
  const key = 'HKCU\\Software\\Dexco test', dir = 'C:\\Giochi\\Città™ Pokémon 原神';
  execFileSync('reg', ['add', key, '/v', 'Dir', '/d', dir, '/f']);
  try { assert.ok((await regQuery(`"${key}" /s`)).includes(dir)); } finally { execFileSync('reg', ['delete', key, '/f']); }
});

test('Steam: achievements in the language of Dexco', () => {
  const root = temp(), dir = path.join(root, 'appcache', 'stats');
  fs.mkdirSync(dir, { recursive: true });
  const z = (s) => Buffer.from(s + '\0'), o = (k, ...v) => Buffer.concat([Buffer.from([0]), z(k), ...v, Buffer.from([8])]), s = (k, v) => Buffer.concat([Buffer.from([1]), z(k), z(v)]);
  fs.writeFileSync(path.join(dir, 'UserGameStatsSchema_1.bin'), Buffer.concat([o('1', o('stats', o('1', s('type', 'ACHIEVEMENTS'), o('bits', o('0', s('name', 'A'), o('display', o('name', s('english', 'First'), s('italian', 'Primo')))))))), Buffer.from([8])]));
  const name = (lang) => { setLang(lang); return achievementList(root, '1', '1')[0].name; };
  assert.deepEqual([name('en'), name('it'), name('fr')], ['First', 'Primo', 'First']);
  setLang('en');
});
