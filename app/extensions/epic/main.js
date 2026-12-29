// Epic Games account, only for achievements (Epic keeps them online, not on disk).
// Sign-in happens on Epic's own page in a launcher window; we keep the refresh token, encrypted with
// Windows' DPAPI (safeStorage), in userData/epic.json. Uses the Epic Games Launcher's public OAuth client,
// like the open-source launchers (Legendary, Heroic).
// Official feature 'epic' (see features.js): until it is installed, nothing here contacts Epic.
const { app, BrowserWindow, ipcMain, safeStorage, session } = require('electron');
const fs = require('fs');
const path = require('path');

const CLIENT = '34a02cf8f4414e29b15921876da36f9a';
const SECRET = 'daafbccc737745039dffe53d94fc76cf';
const OAUTH = 'https://account-public-service-prod03.ol.epicgames.com/account/api/oauth/token';
const REDIRECT = `https://www.epicgames.com/id/api/redirect?clientId=${CLIENT}&responseType=code`;
const GRAPHQL = 'https://graphql.epicgames.com/ue/graphql';

const file = () => path.join(app.getPath('userData'), 'epic.json');
let ctx = null; // set while installed
let access = null; // { token, until }

function saved() { try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return null; } }
function save(t) {
  const refresh = safeStorage.encryptString(t.refresh_token).toString('base64');
  fs.writeFileSync(file(), JSON.stringify({ accountId: t.account_id, displayName: t.displayName, refresh }));
  access = { token: t.access_token, until: Date.parse(t.expires_at) - 60000 };
}

async function oauth(body) {
  const r = await fetch(OAUTH, {
    method: 'POST',
    headers: { Authorization: `Basic ${Buffer.from(`${CLIENT}:${SECRET}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...body, token_type: 'eg1' }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.errorMessage || `Epic: errore ${r.status}`);
  return j;
}

// Opens Epic's sign-in page; resolves with { displayName } once signed in, null if the window is closed.
function login(parent) {
  return new Promise((resolve, reject) => {
    const w = new BrowserWindow({
      parent, modal: !!parent, width: 520, height: 760, autoHideMenuBar: true, title: ctx.t('Accedi a Epic Games'),
      webPreferences: { session: session.fromPartition('epic-login') }, // own cookies, nothing shared with the launcher
    });
    let done = false;
    const finish = (v, e) => { if (done) return; done = true; if (!w.isDestroyed()) w.close(); e ? reject(e) : resolve(v); };
    w.webContents.on('did-finish-load', async () => {
      if (!w.webContents.getURL().startsWith('https://www.epicgames.com/id/api/redirect')) return;
      try {
        const page = JSON.parse(await w.webContents.executeJavaScript('document.body.innerText'));
        if (!page.authorizationCode) { w.loadURL(`https://www.epicgames.com/id/login?redirectUrl=${encodeURIComponent(REDIRECT)}`); return; }
        const t = await oauth({ grant_type: 'authorization_code', code: page.authorizationCode });
        save(t);
        finish({ displayName: t.displayName });
      } catch (e) { finish(null, e); }
    });
    w.on('closed', () => finish(null));
    w.loadURL(`https://www.epicgames.com/id/login?redirectUrl=${encodeURIComponent(REDIRECT)}`);
  });
}

function logout() {
  access = null;
  try { fs.unlinkSync(file()); } catch { /* not signed in */ }
  session.fromPartition('epic-login').clearStorageData().catch(() => {});
}

const status = () => { const s = saved(); return s ? { displayName: s.displayName } : null; };

async function token() {
  if (access && Date.now() < access.until) return access.token;
  const s = saved();
  if (!s) return null;
  try {
    save(await oauth({ grant_type: 'refresh_token', refresh_token: safeStorage.decryptString(Buffer.from(s.refresh, 'base64')) }));
    return access.token;
  } catch (e) { console.error('[epic] token refresh failed:', e.message); return null; }
}

async function graphql(query, variables, auth) {
  const headers = { 'Content-Type': 'application/json' };
  if (auth) headers.Authorization = `bearer ${auth}`;
  const r = await fetch(GRAPHQL, { method: 'POST', headers, body: JSON.stringify({ query, variables }) });
  if (!r.ok) throw new Error(`Epic GraphQL ${r.status}`);
  const { data, errors } = await r.json();
  if (!data) throw new Error(`Epic GraphQL ${errors?.[0]?.message || 'no data'}`); // not an empty list to keep
  return data;
}

const DEFS = `query($sandboxId: String!, $locale: String!) { Achievement { productAchievementsRecordBySandbox(sandboxId: $sandboxId, locale: $locale) {
  achievements { achievement { name hidden unlockedDisplayName lockedDisplayName unlockedDescription lockedDescription unlockedIconLink lockedIconLink } } } } }`;
const PLAYER = `query($epicAccountId: String!, $sandboxId: String!) { PlayerAchievement { playerAchievementGameRecordsBySandbox(epicAccountId: $epicAccountId, sandboxId: $sandboxId) {
  records { playerAchievements { playerAchievement { achievementName unlocked unlockDate } } } } } }`;

const defsCache = new Map(); // language and sandboxId -> { at, list }

// The game's achievements in the launcher's format, with the account's unlocks when signed in.
async function achievements(sandboxId) {
  if (!ctx) return [];
  const locale = ctx.getSettings().lang, key = `${locale} ${sandboxId}`;
  let d = defsCache.get(key);
  if (!d || Date.now() - d.at > 864e5) {
    const data = await graphql(DEFS, { sandboxId, locale });
    d = { at: Date.now(), list: data?.Achievement?.productAchievementsRecordBySandbox?.achievements?.map((x) => x.achievement) || [] };
    defsCache.set(key, d);
  }
  if (!d.list.length) return [];
  const mine = new Map();
  const s = saved();
  if (s) {
    const data = await graphql(PLAYER, { epicAccountId: s.accountId, sandboxId }, await token());
    for (const r of data?.PlayerAchievement?.playerAchievementGameRecordsBySandbox?.records || []) {
      for (const { playerAchievement: p } of r.playerAchievements || []) if (p?.unlocked) mine.set(p.achievementName, p.unlockDate);
    }
  }
  return d.list.map((a) => {
    const unlocked = mine.has(a.name);
    return {
      name: a.unlockedDisplayName || a.lockedDisplayName || a.name,
      description: a.unlockedDescription || a.lockedDescription || '',
      hidden: !!a.hidden,
      unlocked,
      unlockedAt: unlocked ? mine.get(a.name) || undefined : undefined,
      icon: (unlocked ? a.unlockedIconLink : a.lockedIconLink) || a.unlockedIconLink,
    };
  });
}

const HANDLERS = { 'epic:status': status, 'epic:logout': logout };
module.exports = {
  start(c) {
    ctx = c;
    for (const [k, fn] of Object.entries(HANDLERS)) ipcMain.handle(k, () => fn());
    ipcMain.handle('epic:login', () => login(ctx.window()));
  },
  stop() { ctx = null; for (const k of [...Object.keys(HANDLERS), 'epic:login']) ipcMain.removeHandler(k); },
  removed: logout,
  achievements,
};
