// Official Dexco features a person installs from Settings › Marketplace. Their code ships with Dexco (same
// installer, same updates); until one is installed its module is never loaded.
// The verified badge is drawn for what this list contains and nothing else: no manifest, folder or Workshop
// package can add to it. A feature: { id, name, desc, asks: [what it does with the PC, shown before installing], load }
// Its module: { start(ctx), stop(), settings?(patch), session?(s) }, s = { game, paused } or null (no game running).
const FEATURES = [
  {
    id: 'clips', name: 'Clip',
    desc: 'Salva gli ultimi secondi di gioco, guardali e accorciali dentro Dexco.',
    asks: [
      'Registrare la finestra del gioco mentre giochi',
      'Registrare l’audio del gioco, di Discord e del microfono, su tracce separate',
      'Salvare le clip in Video\\Dexco, solo quando lo chiedi tu: niente viene inviato in rete',
    ],
    load: () => require('./clips'),
  },
];

let ctx = null; // { getSettings, saveSettings, ... } passed on to the features
let list = FEATURES;
const live = new Map(); // id -> module, for the installed ones
let last = null; // current session, for a feature installed while a game runs

const wanted = (id) => ctx.getSettings().features?.[id] === true;
function call(m, hook, ...a) { try { m[hook]?.(...a); } catch (e) { console.error('[features]', hook, e); } }
function sync() {
  for (const f of list) {
    if (wanted(f.id) && !live.has(f.id)) {
      try { const m = f.load(); m.start(ctx); live.set(f.id, m); call(m, 'session', last); } catch (e) { console.error('[features] start', f.id, e); }
    } else if (!wanted(f.id) && live.has(f.id)) { const m = live.get(f.id); live.delete(f.id); call(m, 'stop'); }
  }
}

module.exports = {
  init(c, features = FEATURES) { ctx = c; list = features; sync(); },
  list: () => list.map(({ id, name, desc, asks }) => ({ id, name, desc, asks, installed: live.has(id) })),
  set(id, on) {
    if (!list.some((f) => f.id === id)) return;
    ctx.saveSettings({ features: { ...ctx.getSettings().features, [id]: on === true } });
    sync();
  },
  get: (id) => live.get(id) || null,
  settings(patch) { for (const m of live.values()) call(m, 'settings', patch); },
  session(s) { last = s; for (const m of live.values()) call(m, 'session', s); },
  stopAll() { for (const m of live.values()) call(m, 'stop'); live.clear(); },
};
