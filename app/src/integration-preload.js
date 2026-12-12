'use strict';
// Preload of an integration's hidden page (sandboxed, context-isolated). The page (integration.html) runs
// only Dexco's own bootstrap, which starts the integration's code in a Worker and relays its dexco.* calls
// to window.dexco here; every call is checked by src/main/community/host.js against the approved permissions.
const { contextBridge, ipcRenderer } = require('electron');

const call = async (method, ...args) => {
  const r = await ipcRenderer.invoke('int:' + method, ...args);
  if (!r || !r.ok) throw new Error(r ? r.error : 'Errore');
  return r.value;
};
const gameListeners = [];
let onPing = null;

// Heartbeat: the page passes each ping to the worker and answers only when the worker does, so code stuck
// in a loop stops answering.
ipcRenderer.on('int:ping', () => { if (onPing) onPing(); });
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

// For the bootstrap only: the main file's text and the heartbeat.
contextBridge.exposeInMainWorld('dexcoPage', {
  source: () => call('source'),
  onPing: (cb) => { if (!onPing && typeof cb === 'function') onPing = cb; },
  pong: () => ipcRenderer.send('int:pong'),
});
