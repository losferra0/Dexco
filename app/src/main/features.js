// Official Dexco features a person installs from Settings › Marketplace. Their files are not in the installer: they are
// in app/extensions/<id>, downloaded when one is installed and deleted when it is removed (see extensions.js).
// The verified badge is drawn for what this list contains and nothing else: no manifest, folder or Workshop
// package can add to it. A feature: { id, name, desc, asks: [what it does with the PC, shown before installing] }
// `leave` (optional) says what is lost on removal; `data`: its file in the data folder, deleted with it; `page`: its
// scripts for the launcher's page. Its main.js (all hooks optional): start(ctx), stop() (also when Dexco closes),
// removed() (after stop, only when the person removes it), settings(patch), presence(connected) for the pad,
// session(s): { game, started, paused } or null.
// `theme: true`: a look (same files as a community theme) instead of code; main.js adds it to the themes.
const path = require('path');
const { pathToFileURL } = require('url');

const FEATURES = [
  {
    id: 'clips', name: 'Clip', page: ['mp4.js', 'editor.js'],
    desc: 'Salva gli ultimi secondi di gioco, guardali e accorciali dentro Dexco.',
    asks: [
      'Registrare la finestra del gioco mentre giochi',
      'Registrare l’audio del gioco, di Discord e del microfono, su tracce separate',
      'Salvare le clip in Video\\Dexco, solo quando lo chiedi tu: niente viene inviato in rete',
    ],
  },
  {
    id: 'medal', name: 'Medal',
    desc: 'Per chi preferisce l’app Medal: salva le clip con Medal dal menu in gioco. Serve Medal installato sul PC.',
    asks: ['Leggere le clip e gli screenshot che Medal salva sul PC', 'Premere i tasti di Medal quando scegli Salva clip o Screenshot'],
  },
  {
    id: 'breaks', name: 'Promemoria pausa',
    desc: 'Ti ricorda da quanto stai giocando, con un avviso sopra al gioco.',
    asks: ['Mostrare un avviso mentre giochi, quando vuoi tu'],
  },
  {
    id: 'paddesk', name: 'Desktop senza controller',
    desc: 'Quando spegni il controller o lo riponi sulla base, Dexco lascia il posto al desktop; quando lo riaccendi torna in primo piano. Un gioco in corso non viene toccato.',
    asks: ['Ridurre Dexco a icona quando il controller si scollega, e riaprirlo quando si ricollega'],
  },
  {
    id: 'epic', name: 'Obiettivi Epic', data: 'epic.json',
    desc: 'Gli obiettivi dei giochi Epic e, se accedi con il tuo account, quelli che hai sbloccato.',
    asks: ['Chiedere a Epic Games gli obiettivi dei tuoi giochi', 'Se accedi, conservare l’accesso cifrato su questo PC'],
    leave: 'Dexco esce dal tuo account Epic e smette di contattare Epic. Potrai accedere di nuovo quando vuoi.',
  },
  {
    id: 'dexco-3d', name: 'Dexco 3D', theme: true,
    desc: 'Tema: nero e rosso, con pulsanti in rilievo e la stessa luce del logo.',
    asks: ['Cambiare l’aspetto di Dexco, del menu in gioco e delle notifiche'],
    leave: 'Dexco torna al suo aspetto normale.',
  },
];
// What someone updating from a version where these were built in keeps, or null for a new install.
function inherited(had) {
  if (!had.settings && !had.games) return null;
  const s = had.settings || {};
  return { medal: had.medal, breaks: s.remind !== false, paddesk: s.padDesktop !== false, epic: had.epic || (had.games || []).some((g) => g.source === 'epic') };
}

let ctx = null; // { getSettings, saveSettings, files (extensions.js), ... } passed on to the features
let list = FEATURES;
const live = new Map(); // id -> module, for the installed ones
let last = null; // current session, for a feature installed while a game runs
let queue = Promise.resolve(); // one change at a time: they touch the same files
let timer = null;

const wanted = (id) => ctx.getSettings().features?.[id] === true;
const want = (id, on) => ctx.saveSettings({ features: { ...ctx.getSettings().features, [id]: on } });
function call(m, hook, ...a) { try { m[hook]?.(...a); } catch (e) { console.error('[features]', hook, e); } }
function start(f) {
  try { const m = f.theme ? {} : ctx.files.load(f.id); m.start?.(ctx); live.set(f.id, m); call(m, 'session', last); } catch (e) { console.error('[features] start', f.id, e); }
}
async function change(f, on) {
  if (on) {
    if (live.has(f.id)) return;
    await ctx.files.download(f.id);
    want(f.id, true);
    start(f);
    return;
  }
  want(f.id, false);
  const m = live.get(f.id);
  if (m) { live.delete(f.id); call(m, 'stop'); call(m, 'removed'); }
  if (f.data) ctx.forget(f.data);
  try { ctx.files.remove(f.id); } catch (e) { console.error('[features] remove', f.id, e.message); } // sweep() at the next start
}
// Installed, but without the files of this version (Dexco was just updated): downloaded on its own. The PC may
// have started a moment ago, with no network yet: tried again, less and less often.
function complete(wait = 15000) {
  queue = queue.then(async () => {
    const missing = list.filter((f) => wanted(f.id) && !ctx.files.ready(f.id));
    let failed = false;
    for (const f of missing) {
      try { await ctx.files.download(f.id); if (!live.has(f.id)) start(f); } catch (e) { failed = true; console.error('[features] download', f.id, e.message); }
    }
    if (failed) timer = setTimeout(complete, wait, Math.min(wait * 2, 36e5));
    if (missing.some((f) => live.has(f.id))) ctx.changed();
  });
  return queue;
}

module.exports = {
  init(c, features = FEATURES) {
    ctx = c; list = features;
    ctx.files.sweep((id) => list.some((f) => f.id === id && wanted(id)));
    for (const f of list) if (wanted(f.id) && ctx.files.ready(f.id)) start(f);
    return complete();
  },
  // pending: installed, waiting for its files. page: addresses of its scripts, once they are there.
  list: () => list.map(({ id, name, desc, asks, leave, theme, page }) => ({
    id, name, desc, asks, leave, theme, installed: live.has(id), pending: wanted(id) && !live.has(id),
    page: live.has(id) && page ? page.map((file) => pathToFileURL(path.join(ctx.files.dir(id), file)).href) : [],
  })),
  // Rejects when the download fails: nothing changes.
  set(id, on) {
    const f = list.find((x) => x.id === id);
    if (!f) return Promise.resolve();
    const done = queue.then(() => change(f, on));
    queue = done.catch(() => {});
    return done;
  },
  get: (id) => live.get(id) || null,
  has: (id) => live.has(id),
  inherited,
  settings(patch) { for (const m of live.values()) call(m, 'settings', patch); },
  session(s) { last = s; for (const m of live.values()) call(m, 'session', s); },
  presence(connected) { for (const m of live.values()) call(m, 'presence', connected); },
  stopAll() { clearTimeout(timer); for (const m of live.values()) call(m, 'stop'); live.clear(); },
};
