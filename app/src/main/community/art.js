'use strict';
// Image cache for integrations: remote images (https to the declared domains) are downloaded by the main
// process through the integration's own session (so its request filter applies again) and saved under
// integrations-data\<id>\art\<sha1>.<ext>. The launcher, overlay and notifications only ever see the
// local file:// URL, so they never contact a host the user did not approve.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { hostAllowed, pathAllowed } = require('./guard');

const MAX_BYTES = 5 * 1024 * 1024; // one image
const BUDGET = 256 * 1024 * 1024; // whole art folder of one integration
const TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' };

function artDir(dataRoot, id) { return path.join(dataRoot, id, 'art'); }

const sha = (url) => crypto.createHash('sha1').update(url).digest('hex');

// In-memory index of the art folder (sha1 -> file URL) and its size, read once per run of an integration:
// lookups then cost no disk access. `state` is per integration.
function index(dataRoot, id, state) {
  if (state.index) return state.index;
  state.index = new Map();
  state.used = 0;
  const dir = artDir(dataRoot, id);
  try {
    for (const f of fs.readdirSync(dir)) {
      const m = /^([0-9a-f]{40})\.(\w+)$/.exec(f);
      try { state.used += fs.statSync(path.join(dir, f)).size; } catch { /* gone */ }
      if (m && Object.values(TYPES).includes(m[2])) state.index.set(m[1], pathToFileURL(path.join(dir, f)).href);
    }
  } catch { /* none yet */ }
  return state.index;
}

// Already downloaded: file URL, else null.
function cached(dataRoot, id, url, state) { return index(dataRoot, id, state).get(sha(url)) || null; }

// Downloads `url` (already checked against perms.network) with the integration's session.
// Returns the file:// URL or null (refused, too big, not an image, network error).
async function download(ses, dataRoot, id, url, network, state) {
  if (!hostAllowed(url, network)) return null;
  const hit = cached(dataRoot, id, url, state);
  if (hit) return hit;
  if (state.used > BUDGET) return null;
  const dir = artDir(dataRoot, id);
  try {
    const res = await ses.fetch(url, { signal: AbortSignal.timeout(15000), credentials: 'omit' });
    if (!res.ok || !hostAllowed(res.url || url, network)) return null;
    const ext = TYPES[String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()];
    if (!ext) return null;
    if (Number(res.headers.get('content-length')) > MAX_BYTES) return null;
    const chunks = []; let size = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_BYTES) { reader.cancel().catch(() => {}); return null; }
      chunks.push(Buffer.from(value));
    }
    fs.mkdirSync(dir, { recursive: true });
    const p = path.join(dir, `${sha(url)}.${ext}`);
    await fs.promises.writeFile(p + '.tmp', Buffer.concat(chunks));
    await fs.promises.rename(p + '.tmp', p);
    state.used += size;
    const href = pathToFileURL(p).href;
    state.index.set(sha(url), href);
    return href;
  } catch (e) {
    return null;
  }
}

// One image of an integration: local file inside perms.files -> its file URL; remote -> cached copy,
// or null when not downloaded yet. `queue` (Set) collects remote URLs to download later.
function resolve(dataRoot, id, value, perms, queue, state) {
  if (typeof value !== 'string') return null;
  if (/^https:/i.test(value)) {
    if (!hostAllowed(value, perms.network)) return null;
    const hit = cached(dataRoot, id, value, state);
    if (!hit && queue) queue.add(value);
    return hit;
  }
  // sanitizeGames gives real paths for local images; notify icons may be paths or file URLs.
  let p = value;
  if (/^file:/i.test(value)) { try { const u = new URL(value); if (u.hostname) return null; p = require('url').fileURLToPath(u); } catch { return null; } }
  const real = pathAllowed(p, perms.files);
  return real ? pathToFileURL(real).href : null;
}

module.exports = { download, resolve, cached, MAX_BYTES };
