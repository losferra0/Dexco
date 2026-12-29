// Steam: libraryfolders.vdf + appmanifest_*.acf, playtime from localconfig.vdf,
// achievements from the local stats cache (appcache/stats/*.bin), images from appcache/librarycache.
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { execFileSync } = require('child_process');
const { locale } = require('../../renderer/i18n.js');

const LANGUAGE = { it: 'italian', de: 'german', fr: 'french' };

// Tools/redistributables that have appmanifests but aren't games.
// Redistributables, Linux runtimes, Proton, EAC/BattlEye runtimes, SteamVR, Ubisoft Connect Services; the name regex below catches more.
const DENY = new Set(['228980', '1070560', '1391110', '1628350', '1493710', '1826330', '1161040', '250820', '4099820']);
const STEAMID64_BASE = 76561197960265728n;

// Minimal text-VDF parser; keys are lowercased because Steam's casing is inconsistent.
function parseVdf(text) {
  const re = /"((?:[^"\\]|\\.)*)"|([{}])|\/\/[^\n]*/g;
  const root = {}; const stack = [root]; let key = null; let m;
  while ((m = re.exec(text))) {
    if (m[2] === '{') { const o = {}; stack.at(-1)[key] = o; stack.push(o); key = null; }
    else if (m[2] === '}') { stack.pop(); }
    else if (m[1] !== undefined) {
      const s = m[1].replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c === 't' ? '\t' : c));
      if (key === null) key = s.toLowerCase(); else { stack.at(-1)[key] = s; key = null; }
    }
  }
  return root;
}

// Binary KeyValues (appcache/stats/*.bin). appinfo.vdf v29 stores keys as indexes into a string table:
// keyOf reads those. Returns the object, or [object, end offset] when started at an offset.
function parseBinaryVdf(buf, start, keyOf) {
  let i = start || 0;
  const str = () => { const e = buf.indexOf(0, i); const s = buf.toString('utf8', i, e); i = e + 1; return s; };
  const key = keyOf ? () => { const k = keyOf(buf.readUInt32LE(i)); i += 4; return k; } : str;
  const obj = () => {
    const o = {};
    for (;;) {
      const t = buf[i++];
      if (t === 8 || t === undefined) return o;
      const k = key();
      if (t === 0) o[k] = obj();
      else if (t === 1) o[k] = str();
      else if (t === 2) { o[k] = buf.readInt32LE(i); i += 4; }
      else if (t === 3) { o[k] = buf.readFloatLE(i); i += 4; }
      else if (t === 4 || t === 6) { o[k] = buf.readUInt32LE(i); i += 4; }
      else if (t === 7 || t === 10) { o[k] = Number(buf.readBigUInt64LE(i)); i += 8; }
      else throw new Error(`bad binary vdf type ${t}`);
    }
  };
  const o = obj();
  return start === undefined ? o : [o, i];
}

// Games the account owns but hasn't installed: app ids from the licensed packages (packageinfo.vdf,
// package 0 is Steam's own bundle of tools), names and types from the appinfo cache.
// shortcut: packageinfo may keep packages from expired free weekends; Steam's license list is encrypted.
function ownedGames(root) {
  const pk = fs.readFileSync(path.join(root, 'appcache', 'packageinfo.vdf'));
  const owned = new Set();
  for (let i = 8; ;) {
    const id = pk.readUInt32LE(i); i += 4;
    if (id === 0xffffffff) break;
    const [o, end] = parseBinaryVdf(pk, i + 32); i = end; // sha1 (20), change number (4), PICS token (8)
    if (id !== 0) for (const a of Object.values(Object.values(o)[0]?.appids || {})) owned.add(String(a));
  }
  return ownedNames(root, owned);
}

const gameName = (vdf) => { const c = vdf.appinfo?.common; return c && /^game$/i.test(c.type) && c.name; };

// Steam clients from November 2026 (format v42) convert appcache/appinfo.vdf into appcache/appinfo/appinfo_00..ff.vdf
// and delete it: while the single file is there, it is the current one.
function ownedNames(root, owned) {
  const file = path.join(root, 'appcache', 'appinfo.vdf');
  if (exists(file)) return singleAppinfo(fs.readFileSync(file), owned);
  const dir = path.join(root, 'appcache', 'appinfo');
  const out = [];
  for (const f of fs.readdirSync(dir)) {
    if (!/^appinfo_[0-9a-f]{2}\.vdf$/i.test(f)) continue;
    // One shard being rewritten by Steam must not hide the games of the others.
    try { out.push(...shardAppinfo(fs.readFileSync(path.join(dir, f)), owned)); } catch (e) { console.error(`[steam] ${f}:`, e.message); }
  }
  return out;
}

// One v42 shard: header (11 uint32), index, string table, data. Layout: github.com/xPaw/SteamAppInfo.
function shardAppinfo(buf, owned) {
  if (buf.readUInt32LE(0) !== 0x0756442a) throw new Error('unknown appinfo version');
  const count = buf.readUInt32LE(16), strStart = 44 + buf.readUInt32LE(20);
  const data = strStart + buf.readUInt32LE(28);
  const strs = buf.toString('utf8', strStart, data).split('\0');
  const out = [];
  let i = 44;
  for (let n = 0; n < count; n++) {
    const id = String(buf.readUInt32LE(i));
    if (owned.has(id)) {
      const name = gameName(parseBinaryVdf(buf, data + buf.readUInt32LE(i + 4) + 20, (x) => strs[x])[0]); // 20: sha1
      if (name) out.push({ appid: id, name });
    }
    i += 16 + buf.readUInt32LE(i + 12); // entry: id, data offset, data size, size of the rest
  }
  if (i !== strStart) throw new Error('unexpected appinfo index');
  return out;
}

// The single appinfo.vdf of older clients (magic ...29).
function singleAppinfo(ai, owned) {
  if (ai.readUInt32LE(0) !== 0x07564429) return []; // other versions: unknown layout
  const off = Number(ai.readBigInt64LE(8)), strs = [];
  for (let n = ai.readUInt32LE(off), k = off + 4; strs.length < n;) { const e = ai.indexOf(0, k); strs.push(ai.toString('utf8', k, e)); k = e + 1; }
  const out = [];
  for (let i = 16; ;) {
    const id = ai.readUInt32LE(i);
    if (id === 0) break;
    const next = i + 8 + ai.readUInt32LE(i + 4);
    if (owned.has(String(id))) {
      const name = gameName(parseBinaryVdf(ai, i + 68, (x) => strs[x])[0]); // header: state, updated, token, sha1, change, sha1
      if (name) out.push({ appid: String(id), name });
    }
    i = next;
  }
  return out;
}

const readVdf = (p) => { try { return parseVdf(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const exists = (p) => { try { fs.accessSync(p); return true; } catch { return false; } };
const fileUrl = (p) => (exists(p) ? pathToFileURL(p).href : undefined);

function steamPath() {
  try {
    const out = execFileSync('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { encoding: 'utf8', windowsHide: true, timeout: 3000 });
    const m = out.match(/SteamPath\s+REG_SZ\s+(.+)/);
    if (m && exists(m[1].trim())) return path.normalize(m[1].trim());
  } catch { /* not installed */ }
  const def = 'C:\\Program Files (x86)\\Steam';
  return exists(def) ? def : null;
}

// Account id (32-bit) of the most recent login, falling back to the newest localconfig.vdf.
function accountId(root) {
  const users = readVdf(path.join(root, 'config', 'loginusers.vdf'))?.users || {};
  let best = null;
  for (const [id64, u] of Object.entries(users)) {
    const score = (u.mostrecent === '1' ? 1e12 : 0) + Number(u.timestamp || 0);
    if (!best || score > best.score) best = { score, id: String(BigInt(id64) - STEAMID64_BASE) };
  }
  if (best && exists(path.join(root, 'userdata', best.id))) return best.id;
  let newest = null;
  try {
    for (const d of fs.readdirSync(path.join(root, 'userdata'))) {
      try {
        const t = fs.statSync(path.join(root, 'userdata', d, 'config', 'localconfig.vdf')).mtimeMs;
        if (!newest || t > newest.t) newest = { t, id: d };
      } catch { /* no localconfig */ }
    }
  } catch { /* no userdata */ }
  return newest?.id || null;
}

// Full achievement list, in Dexco's language when the schema has it, else in English.
function achievementList(root, acct, appid) {
  try {
    const dir = path.join(root, 'appcache', 'stats');
    const schemaFile = path.join(dir, `UserGameStatsSchema_${appid}.bin`);
    if (!exists(schemaFile)) return [];
    const schema = Object.values(parseBinaryVdf(fs.readFileSync(schemaFile)))[0]?.stats || {};
    let user = {};
    try { user = parseBinaryVdf(fs.readFileSync(path.join(dir, `UserGameStats_${acct}_${appid}.bin`))).cache || {}; } catch { /* never played */ }
    const txt = (t) => (typeof t === 'object' ? t?.[LANGUAGE[locale().slice(0, 2)]] || t?.english || Object.values(t || {})[0] : t) || '';
    const icon = (h) => h && `https://shared.fastly.steamstatic.com/community_assets/images/apps/${appid}/${h}`;
    const list = [];
    for (const [statId, s] of Object.entries(schema)) {
      if (!(s.type === 'ACHIEVEMENTS' || s.type === 4 || s.type === '4') || !s.bits) continue;
      const data = user[statId]?.data || 0;
      const times = user[statId]?.AchievementTimes || {};
      for (const [bit, a] of Object.entries(s.bits)) {
        const d = a.display || {};
        const unlocked = ((data >>> Number(bit)) & 1) === 1;
        list.push({
          name: txt(d.name) || a.name,
          description: txt(d.desc),
          hidden: Number(d.hidden) === 1,
          unlocked,
          unlockedAt: unlocked && times[bit] ? new Date(times[bit] * 1000).toISOString() : undefined,
          icon: icon(unlocked ? d.icon : d.icon_gray || d.icon),
        });
      }
    }
    return list;
  } catch { return []; }
}

function achievements(root, acct, appid) {
  const list = achievementList(root, acct, appid);
  return list.length ? { unlocked: list.filter((a) => a.unlocked).length, total: list.length } : undefined;
}

// Extra data for the game page, loaded on demand.
async function details(appid) {
  return { achievements: root && acct ? achievementList(root, acct, appid) : [] };
}

function images(root, appid) {
  const lc = path.join(root, 'appcache', 'librarycache');
  const dir = path.join(lc, appid);
  // Newer Steam: files directly in <appid>/ or in a hashed subfolder of it; older: <appid>_<name> flat.
  const find = (name) => {
    const direct = path.join(dir, name);
    if (exists(direct)) return direct;
    try {
      for (const sub of fs.readdirSync(dir)) {
        const p = path.join(dir, sub, name);
        if (exists(p)) return p;
      }
    } catch { /* no folder */ }
    const old = path.join(lc, `${appid}_${name.replace('.png', '').replace('.jpg', '')}${path.extname(name)}`);
    return exists(old) ? old : null;
  };
  const local = (n) => { const p = find(n); return p ? pathToFileURL(p).href : undefined; };
  return {
    // Newer Steam caches the portrait cover as library_capsule.jpg (300x450). Gaps are filled by artwork.js.
    cover: local('library_600x900.jpg') || local('library_capsule.jpg'),
    hero: local('library_hero.jpg'),
    logo: local('logo.png'),
  };
}

const root = steamPath();
const libraries = () => {
  if (!root) return [];
  const lf = readVdf(path.join(root, 'steamapps', 'libraryfolders.vdf'))?.libraryfolders || {};
  const dirs = Object.values(lf).map((l) => (typeof l === 'object' ? l.path : l)).filter(Boolean)
    .map((p) => path.join(p, 'steamapps'));
  const uniq = new Map([path.join(root, 'steamapps'), ...dirs].map((d) => [d.toLowerCase(), d]));
  return [...uniq.values()].filter(exists);
};
const acct = root ? accountId(root) : null;
const localConfigDir = acct ? path.join(root, 'userdata', acct, 'config') : null;

async function scan() {
  if (!root) return [];
  const apps = localConfigDir
    ? readVdf(path.join(localConfigDir, 'localconfig.vdf'))?.userlocalconfigstore?.software?.valve?.steam?.apps || {}
    : {};
  const games = [];
  for (const lib of libraries()) {
    let files = [];
    try { files = fs.readdirSync(lib).filter((f) => /^appmanifest_\d+\.acf$/.test(f)); } catch { continue; }
    for (const f of files) {
      const st = readVdf(path.join(lib, f))?.appstate;
      if (!st?.appid || DENY.has(st.appid)) continue;
      if (/redistributable|proton|steam linux runtime|steamworks/i.test(st.name || '')) continue;
      if (!(Number(st.stateflags) & 4)) continue; // 4 = fully installed
      const local = apps[st.appid] || {};
      const lastUnix = Number(local.lastplayed || st.lastplayed || 0);
      games.push({
        id: `steam:${st.appid}`,
        source: 'steam',
        title: st.name || `App ${st.appid}`,
        installed: true,
        launch: { type: 'uri', target: `steam://rungameid/${st.appid}` },
        installDir: st.installdir ? path.join(lib, 'common', st.installdir) : undefined,
        images: images(root, st.appid),
        stats: {
          playtimeMinutes: local.playtime !== undefined ? Number(local.playtime) : undefined,
          lastPlayed: lastUnix ? new Date(lastUnix * 1000).toISOString() : undefined,
          achievements: acct ? achievements(root, acct, st.appid) : undefined,
        },
      });
    }
  }
  // Owned, not installed: listed too (the library filters them; home shows them only if asked to).
  const have = new Set(games.map((g) => g.id));
  let owned = [];
  try { owned = ownedGames(root); } catch (e) { console.error('[steam] giochi posseduti non leggibili:', e.message); }
  for (const { appid, name } of owned) {
    if (have.has(`steam:${appid}`) || DENY.has(appid) || appid === '480') continue; // 480: Spacewar, Steam's test app
    const local = apps[appid] || {};
    const lastUnix = Number(local.lastplayed || 0);
    games.push({
      id: `steam:${appid}`, source: 'steam', title: name, installed: false,
      launch: { type: 'uri', target: `steam://install/${appid}` },
      images: images(root, appid),
      stats: {
        playtimeMinutes: local.playtime !== undefined ? Number(local.playtime) : undefined,
        lastPlayed: lastUnix ? new Date(lastUnix * 1000).toISOString() : undefined,
        achievements: acct ? achievements(root, acct, appid) : undefined,
      },
    });
  }
  return games;
}

module.exports = {
  scan,
  details,
  watchPaths: root ? [...libraries(), ...(localConfigDir ? [localConfigDir] : [])] : [],
  _test: { parseVdf, parseBinaryVdf, ownedGames, achievementList },
};
