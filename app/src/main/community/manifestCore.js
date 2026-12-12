// Pure manifest rules shared by Dexco and the Workshop Worker: no Node built-ins, no Electron.
const ID_RE = /^[a-z0-9][a-z0-9-]{1,39}$/;
const VERSION_RE = /^\d+\.\d+\.\d+$/;
const REQUIRED = { theme: ['id', 'name', 'version'], integration: ['id', 'name', 'version', 'main'] };

function parseVersion(v) {
  const m = /^\s*(\d+)\.(\d+)\.(\d+)/.exec(String(v));
  return m ? [+m[1], +m[2], +m[3]] : null;
}

// Supports only ">=X.Y.Z" and "" (any version).
function satisfies(version, range) {
  const r = String(range == null ? '' : range).trim();
  if (!r) return true;
  const m = /^>=\s*(\d+\.\d+\.\d+)$/.exec(r);
  if (!m) return false;
  const have = parseVersion(version), need = parseVersion(m[1]);
  if (!have || !need) return false;
  for (let i = 0; i < 3; i++) {
    if (have[i] !== need[i]) return have[i] > need[i];
  }
  return true;
}

// Checks a parsed manifest. `opts.strictVersion` (Worker only) demands X.Y.Z; the Dexco range is checked
// only when appVersion is a non-empty string.
function validateManifest(kind, manifest, folderName, appVersion, opts = {}) {
  const fail = (error, errorParams) => ({ ok: false, error, errorParams: errorParams || null });
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) return fail('JSON non valido');
  if (typeof manifest.id !== 'string' || !ID_RE.test(manifest.id) || manifest.id !== folderName) return fail('Id non valido');
  for (const f of REQUIRED[kind] || REQUIRED.theme) {
    if (typeof manifest[f] !== 'string' || !manifest[f]) return fail('Campo mancante: {f}', { f });
  }
  if (opts && opts.strictVersion === true && !VERSION_RE.test(manifest.version)) return fail('Versione non valida');
  if (manifest.dexco != null && typeof appVersion === 'string' && appVersion && !satisfies(appVersion, manifest.dexco)) {
    return fail('Richiede Dexco {v}', { v: String(manifest.dexco) });
  }
  return { ok: true, error: null, errorParams: null };
}

function uniqStrings(arr, map) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const v of arr) {
    if (typeof v !== 'string') continue;
    const s = map(v.trim());
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

function normalizePermissions(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const panel = r.panel && typeof r.panel === 'object' && typeof r.panel.url === 'string' && r.panel.url
    ? { url: r.panel.url, title: typeof r.panel.title === 'string' ? r.panel.title : '' }
    : null;
  return {
    notify: r.notify === true,
    games: r.games === true,
    panel,
    network: uniqStrings(r.network, s => s.toLowerCase()),
    files: uniqStrings(r.files, s => s),
    registry: uniqStrings(r.registry, s => s),
    launch: uniqStrings(r.launch, s => s.replace(/:+$/, '').toLowerCase()),
  };
}

// Returns only what `requested` asks for beyond `approved`, or null if nothing new.
function newPermissions(approved, requested) {
  const a = approved ? normalizePermissions(approved) : normalizePermissions(null);
  const q = normalizePermissions(requested);
  const diff = {
    notify: q.notify && !a.notify,
    games: q.games && !a.games,
    panel: q.panel && (!a.panel || a.panel.url !== q.panel.url) ? q.panel : null,
    network: q.network.filter(x => !a.network.includes(x)),
    files: q.files.filter(x => !a.files.includes(x)),
    registry: q.registry.filter(x => !a.registry.includes(x)),
    launch: q.launch.filter(x => !a.launch.includes(x)),
  };
  const any = diff.notify || diff.games || diff.panel || diff.network.length || diff.files.length ||
    diff.registry.length || diff.launch.length;
  return any ? diff : null;
}

function describePermissions(p) {
  const out = [];
  if (p.notify) out.push(['Mostrare notifiche', {}]);
  if (p.games) out.push(['Aggiungere giochi alla libreria', {}]);
  if (p.panel) {
    let host = p.panel.url;
    try { host = new URL(p.panel.url).host || p.panel.url; } catch { /* shown as written */ }
    out.push(['Aprire il pannello {title} ({host})', { title: p.panel.title || host, host }]);
  }
  for (const host of p.network) out.push(['Collegarsi a {host}', { host }]);
  for (const f of p.files) out.push(['Leggere i file in {path}', { path: f }]);
  for (const key of p.registry) out.push(['Leggere il registro in {key}', { key }]);
  if (p.launch.includes('exe')) for (const f of p.files) out.push(['Avviare programmi in {path}', { path: f }]);
  for (const scheme of p.launch) if (scheme !== 'exe') out.push(['Aprire link {scheme}:', { scheme }]);
  return out;
}

// True when both sets ask for the same things (lists compared without regard to order).
function samePermissions(a, b) {
  const key = (p) => {
    const n = normalizePermissions(p);
    for (const k of ['network', 'files', 'registry', 'launch']) n[k] = [...n[k]].sort();
    return JSON.stringify([n.notify, n.games, n.panel && [n.panel.url, n.panel.title], n.network, n.files, n.registry, n.launch]);
  };
  return key(a) === key(b);
}

module.exports = {
  ID_RE, VERSION_RE, satisfies, validateManifest, normalizePermissions, newPermissions, describePermissions, samePermissions,
};
