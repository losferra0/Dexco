// The files of the official features (see features.js). They are not part of the installer: each one is downloaded
// when it is installed, from the folder app/extensions of Dexco's repository, at the tag of this very version, and
// deleted when it is removed. extensions.json (made by build/extensions.js) ships with Dexco and holds the SHA-256 of
// every file: a file that differs is never kept nor run. After an update, only what changed is downloaded again.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SOURCE = (version) => `https://raw.githubusercontent.com/losferra0/Dexco/v${version}/app/extensions`;
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

// root: where they are kept; read(id, file): a promise of the bytes of a file.
function store({ root, read, hashes = require('./extensions.json') }) {
  const dir = (id) => path.join(root, id);
  const rm = (p) => fs.rmSync(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  const good = (id, file) => { try { return sha256(fs.readFileSync(path.join(dir(id), file))) === hashes[id][file]; } catch { return false; } };
  return {
    dir,
    ready: (id) => Object.keys(hashes[id]).every((file) => good(id, file)),
    // All or nothing: written only once every file has arrived and is the right one.
    async download(id) {
      const missing = Object.keys(hashes[id]).filter((file) => !good(id, file));
      const data = await Promise.all(missing.map((file) => read(id, file)));
      missing.forEach((file, i) => { if (sha256(data[i]) !== hashes[id][file]) throw new Error(`${id}/${file}: not the file of this version`); });
      missing.forEach((file, i) => { const to = path.join(dir(id), file); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, data[i]); });
    },
    load: (id) => require(path.join(dir(id), 'main.js')),
    remove(id) {
      for (const k of Object.keys(require.cache)) if (k.startsWith(dir(id) + path.sep)) delete require.cache[k];
      rm(dir(id));
    },
    // What a removal could not delete (a file in use) goes at the next start.
    sweep(keep) { for (const d of fs.existsSync(root) ? fs.readdirSync(root) : []) if (!keep(d)) try { rm(path.join(root, d)); } catch (e) { console.error('[extensions]', e.message); } },
  };
}
// GitHub now and then answers 503 for a few seconds: asked again, up to `tries` times.
const online = (get, version, tries = 5, pause = 1000) => async function read(id, file, n = 1) {
  try {
    const r = await get(`${SOURCE(version)}/${id}/${file}`, { signal: AbortSignal.timeout(30000), cache: 'no-store' });
    if (!r.ok) throw Object.assign(new Error(`${id}/${file}: ${r.status}`), { final: r.status === 404 });
    return Buffer.from(await r.arrayBuffer());
  } catch (e) {
    if (e.final || n >= tries) throw e;
    await new Promise((ok) => setTimeout(ok, pause * 2 ** (n - 1)));
    return read(id, file, n + 1);
  }
};

module.exports = { store, online, sha256 };
