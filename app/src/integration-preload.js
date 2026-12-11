'use strict';
// Preload of an integration's hidden page (sandboxed, context-isolated): the only way out is window.dexco,
// whose calls are checked by src/main/community/host.js against the permissions the user approved.
const { contextBridge, ipcRenderer } = require('electron');

const call = async (method, ...args) => {
  const r = await ipcRenderer.invoke('int:' + method, ...args);
  if (!r || !r.ok) throw new Error(r ? r.error : 'Errore');
  return r.value;
};
const gameListeners = [];

ipcRenderer.on('int:ping', () => ipcRenderer.send('int:pong')); // heartbeat: a page stuck in a loop stops answering
ipcRenderer.on('int:game', (_e, d) => {
  for (const cb of gameListeners) { try { cb({ id: d.id, title: d.title, state: d.state }); } catch (err) { console.error(err); } }
});

contextBridge.exposeInMainWorld('dexco', {
  notify: (n) => call('notify', n),
  games: { set: (list) => call('games.set', list) },
  files: { read: (p, enc) => call('files.read', p, enc), list: (dir) => call('files.list', dir) },
  registry: { read: (key, value) => call('registry.read', key, value) },
  panel: { badge: (n) => call('panel.badge', n) },
  storage: { get: (key) => call('storage.get', key), set: (key, value) => call('storage.set', key, value) },
  on: (event, cb) => { if (event === 'game' && typeof cb === 'function' && gameListeners.length < 50) gameListeners.push(cb); },
});
