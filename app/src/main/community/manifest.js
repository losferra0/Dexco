// Reads and validates community packages (themes and integrations). Pure Node, no Electron.
const fs = require('fs');
const path = require('path');
const core = require('./manifestCore');

const { ID_RE, satisfies, normalizePermissions, newPermissions, describePermissions, samePermissions } = core;
const FILE = { theme: 'theme.json', integration: 'integration.json' };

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

  const v = core.validateManifest(kind, manifest, base, appVersion == null ? '' : String(appVersion));
  if (!v.ok) return fail(v.error, v.errorParams);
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

module.exports = { ID_RE, satisfies, readPackage, scanDir, normalizePermissions, newPermissions, describePermissions, samePermissions };
