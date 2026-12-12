// Reads and validates community packages (themes and integrations). Pure Node, no Electron.
const fs = require('fs');
const path = require('path');

const ID_RE = /^[a-z0-9][a-z0-9-]{1,39}$/;
const FILE = { theme: 'theme.json', integration: 'integration.json' };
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

function readPackage(kind, dir, appVersion) {
  const base = path.basename(dir);
  const pkg = {
    kind, id: base, dir, name: base, author: '', version: '', ok: false,
    error: null, errorParams: null, manifest: {},
  };
  const fail = (error, params) => { pkg.error = error; pkg.errorParams = params || null; return pkg; };

  let raw;
  try { raw = fs.readFileSync(path.join(dir, FILE[kind]), 'utf8'); } catch (e) { return fail('File mancante'); }
  let manifest;
  try { manifest = JSON.parse(raw.replace(/^﻿/, '')); } catch (e) { return fail('JSON non valido'); }
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) return fail('JSON non valido');
  pkg.manifest = manifest;
  if (typeof manifest.name === 'string' && manifest.name) pkg.name = manifest.name;
  if (typeof manifest.author === 'string') pkg.author = manifest.author;
  if (typeof manifest.version === 'string') pkg.version = manifest.version;

  if (typeof manifest.id !== 'string' || !ID_RE.test(manifest.id) || manifest.id !== base) return fail('Id non valido');
  for (const f of REQUIRED[kind]) {
    if (typeof manifest[f] !== 'string' || !manifest[f]) return fail('Campo mancante: {f}', { f });
  }
  if (manifest.dexco != null && !satisfies(appVersion, manifest.dexco)) {
    return fail('Richiede Dexco {v}', { v: String(manifest.dexco) });
  }
  pkg.ok = true;
  return pkg;
}

function scanDir(kind, root, appVersion) {
  let entries;
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch (e) { return []; }
  return entries
    .filter(e => e.isDirectory())
    .map(e => readPackage(kind, path.join(root, e.name), appVersion))
    .sort((a, b) => a.name.localeCompare(b.name));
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
  if (p.panel) out.push(['Aprire il pannello {title}', { title: p.panel.title || p.panel.url }]);
  for (const host of p.network) out.push(['Collegarsi a {host}', { host }]);
  for (const f of p.files) out.push(['Leggere i file in {path}', { path: f }]);
  for (const key of p.registry) out.push(['Leggere il registro in {key}', { key }]);
  if (p.launch.includes('exe')) for (const f of p.files) out.push(['Avviare programmi in {path}', { path: f }]);
  for (const scheme of p.launch) if (scheme !== 'exe') out.push(['Aprire link {scheme}:', { scheme }]);
  return out;
}

module.exports = { ID_RE, satisfies, readPackage, scanDir, normalizePermissions, newPermissions, describePermissions };
