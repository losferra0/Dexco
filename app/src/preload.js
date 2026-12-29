const { contextBridge, ipcRenderer, sharedTexture } = require('electron');

contextBridge.exposeInMainWorld('launcher', {
  listGames: () => ipcRenderer.invoke('games:list'),
  refreshGames: () => ipcRenderer.invoke('games:refresh'),
  launchGame: (id) => ipcRenderer.invoke('games:launch', id),
  gameDetails: (id) => ipcRenderer.invoke('games:details', id),
  palette: (url) => ipcRenderer.invoke('image:palette', url),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  onGamesUpdated: (cb) => {
    const listener = (_e, games) => cb(games);
    ipcRenderer.on('games:updated', listener);
    return () => ipcRenderer.off('games:updated', listener);
  },
  cancelLaunch: () => ipcRenderer.invoke('games:cancel'),
  introMode: () => ipcRenderer.invoke('intro:mode'),
  updateCheck: () => ipcRenderer.invoke('update:check'),
  updateInstall: () => ipcRenderer.invoke('update:install'),
  onUpdate: (cb) => { for (const ch of ['available', 'none', 'progress', 'error']) ipcRenderer.on('update:' + ch, (_e, d) => cb(ch, d)); },
  onIntro: (cb) => ipcRenderer.on('intro:play', () => cb()),
  onPadPresence: (cb) => { for (const ch of ['sleep', 'fade', 'cover', 'wake']) ipcRenderer.on('pad:' + ch, () => cb(ch)); }, // the pad went to its dock / came back (see app.js)
  onPadBack: (cb) => ipcRenderer.on('pad:back', () => cb()), // B on the pad while a panel page has the focus
  onGameState: (cb) => {
    const listener = (_e, s) => cb(s);
    ipcRenderer.on('game:state', listener);
    return () => ipcRenderer.off('game:state', listener);
  },
  quit: () => window.close(),
  win: (cmd) => ipcRenderer.invoke('win:' + cmd), // minimize | maximize | close
  // overlay page
  onOverlay: (cb) => {
    const on = (ch) => ipcRenderer.on(ch, (_e, data) => cb(ch.split(':')[1], data));
    ['overlay:open', 'overlay:close', 'overlay:nav'].forEach(on);
  },
  overlayHide: () => ipcRenderer.invoke('overlay:hide'),
  overlayHidden: () => ipcRenderer.invoke('overlay:hidden'),
  closeGame: () => ipcRenderer.invoke('game:close'),
  runningGame: () => ipcRenderer.invoke('game:running'), // checked live: { id, title } | null
  resumeGame: () => ipcRenderer.invoke('game:resume'),
  toLibrary: () => ipcRenderer.invoke('game:library'),
  setVolume: (pct) => ipcRenderer.invoke('game:volume', pct),
  // official features (Settings › Marketplace)
  featuresList: () => ipcRenderer.invoke('features:list'), // [{ id, name, desc, asks, installed, pending, page }]
  featureSet: (id, on) => ipcRenderer.invoke('features:set', id, on),
  onFeatures: (cb) => { ipcRenderer.on('features:changed', () => cb()); }, // one that was waiting for its download is ready
  // clips: these answer only while the feature is installed
  clipsList: (id) => ipcRenderer.invoke('clips:list', id), // [{ type: 'clip' | 'shot', url, thumb, time, own }]
  clipsCapture: (kind) => ipcRenderer.invoke('clips:capture', kind), // 'clip' | 'shot'; true once saved
  clipsRead: (url) => ipcRenderer.invoke('clips:read', url),
  clipsCopy: (url, data) => ipcRenderer.invoke('clips:copy', url, data), // the address of the new file
  clipsTrash: (url) => ipcRenderer.invoke('clips:trash', url),
  clipsFolder: () => ipcRenderer.invoke('clips:folder'),
  // recorder page
  onRec: (cb) => ipcRenderer.on('rec', (_e, type, data) => cb(type, data)),
  onPicture: (cb) => sharedTexture.setSharedTextureReceiver(async ({ importedSharedTexture: t }, us) => {
    const f = t.getVideoFrame();
    try { cb(f, us); } finally { f.close(); t.release(); }
  }),
  recState: (live) => ipcRenderer.invoke('rec:state', live),
  recFile: (data) => ipcRenderer.invoke('rec:file', data),
  themesList: () => ipcRenderer.invoke('themes:list'), // community themes: Pkg[]
  themeCss: () => ipcRenderer.invoke('themes:css'), // CSS of the active community theme ('' if none)
  onThemeChanged: (cb) => { ipcRenderer.on('theme:changed', () => cb()); },
  // community integrations (Settings › Community) and their web panels
  integrationsList: () => ipcRenderer.invoke('integrations:list'), // [{ id, name, author, version, ok, error, errorParams, enabled, state, permissions }]
  integrationEnable: (id, shown) => ipcRenderer.invoke('integrations:enable', id, shown), // shown: the permissions the user approved; refused if they changed
  integrationDisable: (id) => ipcRenderer.invoke('integrations:disable', id),
  onIntegrations: (cb) => { ipcRenderer.on('integrations:changed', () => cb()); },
  panelsStatus: () => ipcRenderer.invoke('panels:status'), // [{ id, title, badge }]
  panelShow: (id, rect) => ipcRenderer.invoke('panel:show', id, rect),
  panelBounds: (rect) => ipcRenderer.invoke('panel:bounds', rect),
  panelHide: () => ipcRenderer.invoke('panel:hide'),
  onPanels: (cb) => { ipcRenderer.on('panels:status', (_e, s) => cb(s)); },
  openCommunityFolder: (kind) => ipcRenderer.invoke('community:openFolder', kind), // 'themes' | 'integrations'
  openCommunityGuide: () => ipcRenderer.invoke('community:guide'),
  localApiInfo: () => ipcRenderer.invoke('localApi:info'), // { enabled, running, port, token, error }
  appInfo: () => ipcRenderer.invoke('app:info'), // { version, electron, themes, dataDir }
  previewOverlay: (id) => ipcRenderer.invoke('preview:overlay', id),
  previewNotify: (id, delay) => ipcRenderer.invoke('preview:notify', id, delay),
  openDataFolder: () => ipcRenderer.invoke('app:openData'),
  manualPick: () => ipcRenderer.invoke('manual:pick'), // file dialog: { exe, title } or null
  manualAdd: (title, args) => ipcRenderer.invoke('manual:add', title, args), // adds the exe just picked, args as one string
  manualRemove: (id) => ipcRenderer.invoke('manual:remove', id),
  epicStatus: () => ipcRenderer.invoke('epic:status'), // { displayName } | null
  epicLogin: () => ipcRenderer.invoke('epic:login'),
  epicLogout: () => ipcRenderer.invoke('epic:logout'),
  // notification page
  onNotify: (cb) => ipcRenderer.on('notify:show', (_e, n) => cb(n)),
  notifyIdle: () => ipcRenderer.invoke('notify:idle'),
});
