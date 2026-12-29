'use strict';
const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('module');
const load = Module._load;
const ipcMain = { handle() {}, removeHandler() {} };
Module._load = (id, ...a) => (id === 'electron' ? { ipcMain, app: { getPath: () => require('os').tmpdir() } } : load(id, ...a));
const epic = require('../extensions/epic/main.js');
Module._load = load;

test('Epic: achievements in the language of Dexco, a refused answer is asked again', async () => {
  let lang = 'fr', reply = { data: null, errors: [{ message: 'busy' }] };
  const asked = [];
  mock.method(globalThis, 'fetch', async (_u, o) => { asked.push(JSON.parse(o.body).variables.locale); return { ok: true, json: async () => reply }; });
  epic.start({ getSettings: () => ({ lang }) });
  await assert.rejects(epic.achievements('s'), /busy/);
  reply = { data: { Achievement: { productAchievementsRecordBySandbox: { achievements: [{ achievement: { name: 'a', unlockedDisplayName: 'A' } }] } } } };
  assert.equal((await epic.achievements('s'))[0].name, 'A');
  await epic.achievements('s'); // kept
  lang = 'de';
  await epic.achievements('s');
  assert.deepEqual(asked, ['fr', 'fr', 'de']);
  epic.stop(); mock.restoreAll();
});
