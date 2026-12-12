const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const core = require('../src/main/community/manifestCore');

const theme = { id: 'brace', name: 'Brace', version: '1.0.0' };

test('valid theme manifest passes', () => {
  assert.deepStrictEqual(core.validateManifest('theme', theme, 'brace'), { ok: true, error: null, errorParams: null });
});

test('folder name must equal the id', () => {
  const r = core.validateManifest('theme', theme, 'other');
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.error, 'Id non valido');
});

test('integration needs main', () => {
  const r = core.validateManifest('integration', theme, 'brace');
  assert.strictEqual(r.error, 'Campo mancante: {f}');
  assert.deepStrictEqual(r.errorParams, { f: 'main' });
});

test('strictVersion rejects non X.Y.Z versions only when asked', () => {
  const m = { ...theme, version: '1.0' };
  assert.strictEqual(core.validateManifest('theme', m, 'brace', undefined, { strictVersion: true }).error, 'Versione non valida');
  assert.strictEqual(core.validateManifest('theme', m, 'brace').ok, true);
  const beta = { ...theme, version: '1.0.0-beta' };
  assert.strictEqual(core.validateManifest('theme', beta, 'brace').ok, true);
  assert.strictEqual(core.validateManifest('theme', beta, 'brace', '0.2.1', { strictVersion: true }).error, 'Versione non valida');
});

test('dexco range checked only with appVersion', () => {
  const m = { ...theme, dexco: '>=9.0.0' };
  const r = core.validateManifest('theme', m, 'brace', '0.2.1');
  assert.strictEqual(r.error, 'Richiede Dexco {v}');
  assert.deepStrictEqual(r.errorParams, { v: '>=9.0.0' });
  assert.strictEqual(core.validateManifest('theme', m, 'brace').ok, true);
});

test('array or null manifest is invalid JSON', () => {
  assert.strictEqual(core.validateManifest('theme', [], 'brace').error, 'JSON non valido');
  assert.strictEqual(core.validateManifest('theme', null, 'brace').error, 'JSON non valido');
});

test('exports', () => {
  assert.ok(core.ID_RE.test('brace'));
  assert.ok(core.VERSION_RE.test('1.2.3'));
  assert.ok(!core.VERSION_RE.test('1.2'));
  for (const k of ['satisfies', 'normalizePermissions', 'newPermissions', 'describePermissions', 'samePermissions']) {
    assert.strictEqual(typeof core[k], 'function');
  }
});

test('core has no require() calls', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/main/community/manifestCore.js'), 'utf8');
  assert.strictEqual((src.match(/require\(/g) || []).length, 0);
});
