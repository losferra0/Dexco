// Official Dexco features a person installs from Settings › Marketplace. Their code ships with Dexco (same
// installer, same updates); until one is installed its module is never started.
// The verified badge is drawn for what this list contains and nothing else: no manifest, folder or Workshop
// package can add to it. A feature: { id, name, desc, asks: [what it does with the PC, shown before installing], load }
// `leave` (optional) says what is lost on removal. Its module (all hooks optional): start(ctx), stop() (also when Dexco
// closes), removed() (after stop, only when the person removes it), settings(patch), session(s): { game, paused } or null.
// `theme: true`: a look in src/themes/<id> (same files as a community theme) instead of code; main.js adds it to the themes.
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
  {
    id: 'medal', name: 'Medal',
    desc: 'Per chi preferisce l’app Medal: salva le clip con Medal dal menu in gioco. Serve Medal installato sul PC.',
    asks: ['Leggere le clip e gli screenshot che Medal salva sul PC', 'Premere i tasti di Medal quando scegli Salva clip o Screenshot'],
    load: () => require('./medal'),
  },
  {
    id: 'breaks', name: 'Promemoria pausa',
    desc: 'Ti ricorda da quanto stai giocando, con un avviso sopra al gioco.',
    asks: ['Mostrare un avviso mentre giochi, quando vuoi tu'],
    load: () => ({}), // main.js asks has('breaks')
  },
  {
    id: 'paddesk', name: 'Desktop senza controller',
    desc: 'Quando spegni il controller o lo riponi sulla base, Dexco lascia il posto al desktop; quando lo riaccendi torna in primo piano. Un gioco in corso non viene toccato.',
    asks: ['Ridurre Dexco a icona quando il controller si scollega, e riaprirlo quando si ricollega'],
    load: () => ({}), // main.js asks has('paddesk')
  },
  {
    id: 'epic', name: 'Obiettivi Epic',
    desc: 'Gli obiettivi dei giochi Epic e, se accedi con il tuo account, quelli che hai sbloccato.',
    asks: ['Chiedere a Epic Games gli obiettivi dei tuoi giochi', 'Se accedi, conservare l’accesso cifrato su questo PC'],
    leave: 'Dexco esce dal tuo account Epic e smette di contattare Epic. Potrai accedere di nuovo quando vuoi.',
    load: () => require('./epicAccount'),
  },
  {
    id: 'dexco-3d', name: 'Dexco 3D', theme: true,
    desc: 'Tema: nero e rosso, con pulsanti in rilievo e la stessa luce del logo.',
    asks: ['Cambiare l’aspetto di Dexco, del menu in gioco e delle notifiche'],
    leave: 'Dexco torna al suo aspetto normale.',
    load: () => ({}),
  },
];
// What someone updating from a version where these were built in keeps, or null for a new install.
function inherited(had) {
  if (!had.settings && !had.games) return null;
  const s = had.settings || {};
  return { medal: had.medal, breaks: s.remind !== false, paddesk: s.padDesktop !== false, epic: had.epic || (had.games || []).some((g) => g.source === 'epic') };
}

let ctx = null; // { getSettings, saveSettings, ... } passed on to the features
let list = FEATURES;
const live = new Map(); // id -> module, for the installed ones
let last = null; // current session, for a feature installed while a game runs

const wanted = (id) => ctx.getSettings().features?.[id] === true;
function call(m, hook, ...a) { try { m[hook]?.(...a); } catch (e) { console.error('[features]', hook, e); } }
function sync() {
  for (const f of list) {
    if (wanted(f.id) && !live.has(f.id)) {
      try { const m = f.load(); m.start?.(ctx); live.set(f.id, m); call(m, 'session', last); } catch (e) { console.error('[features] start', f.id, e); }
    } else if (!wanted(f.id) && live.has(f.id)) { const m = live.get(f.id); live.delete(f.id); call(m, 'stop'); call(m, 'removed'); }
  }
}

module.exports = {
  init(c, features = FEATURES) { ctx = c; list = features; sync(); },
  list: () => list.map(({ id, name, desc, asks, leave, theme }) => ({ id, name, desc, asks, leave, theme, installed: live.has(id) })),
  set(id, on) {
    if (!list.some((f) => f.id === id)) return;
    ctx.saveSettings({ features: { ...ctx.getSettings().features, [id]: on === true } });
    sync();
  },
  get: (id) => live.get(id) || null,
  has: (id) => live.has(id),
  inherited,
  settings(patch) { for (const m of live.values()) call(m, 'settings', patch); },
  session(s) { last = s; for (const m of live.values()) call(m, 'session', s); },
  stopAll() { for (const m of live.values()) call(m, 'stop'); live.clear(); },
};
