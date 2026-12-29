// Fills missing artwork (cover / hero / logo) from the Steam store, for any library:
// Steam games by appid, the others by an exact title match in the Steam store search.
// No API key needed. Results are cached in userData/artwork.json; misses are retried after a week.
const { net } = require('electron');

const CDN = 'https://shared.steamstatic.com/store_item_assets/';
const RETRY_MS = 7 * 24 * 3600 * 1000;
const norm = (s) => String(s).toLowerCase().replace(/[™®©]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

async function getJson(url) {
  const res = await net.fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function findAppId(title) {
  const r = await getJson(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(title)}&cc=IT&l=italian`);
  const hit = (r.items || []).find((i) => i.type === 'app' && norm(title) && norm(i.name) === norm(title));
  return hit ? String(hit.id) : null;
}

// One request for many apps. Returns { appid: { cover, hero, logo } }.
async function assets(appids) {
  const input = { ids: appids.map((a) => ({ appid: Number(a) })), context: { language: 'italian', country_code: 'IT' }, data_request: { include_assets: true } };
  const r = await getJson(`https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`);
  const out = {};
  for (const it of r.response?.store_items || []) {
    const a = it.assets;
    if (!a?.asset_url_format) continue;
    const url = (f) => f && CDN + a.asset_url_format.replace('${FILENAME}', f);
    out[it.appid] = {
      cover: url(a.library_capsule_2x || a.library_capsule),
      hero: url(a.library_hero_2x || a.library_hero || a.raw_page_background),
      logo: url(a.library_logo_2x || a.library_logo),
    };
  }
  // The store API leaves the logo out; older apps still have it at the unhashed path.
  await Promise.all(Object.entries(out).map(async ([id, img]) => {
    if (img.logo) return;
    for (const f of ['logo_2x.png', 'logo.png']) {
      const u = `${CDN}steam/apps/${id}/${f}`;
      const ok = await net.fetch(u, { method: 'HEAD', signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false);
      if (ok) { img.logo = u; return; }
    }
  }));
  return out;
}

const missing = (g) => !g.images?.cover || !g.images?.hero || !g.images?.logo;
const clean = (o) => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v));

// cache: { [gameId]: { ts, images } }. Returns the games with local images first, store images in the gaps.
async function fill(games, cache) {
  const now = Date.now();
  const todo = games.filter((g) => missing(g) && !(cache[g.id] && now - cache[g.id].ts < RETRY_MS));
  if (todo.length) {
    try {
      const ids = new Map(); // gameId -> appid
      await Promise.all(todo.map(async (g) => {
        const id = g.source === 'steam' ? g.id.split(':')[1] : await findAppId(g.title); // network errors abort the batch: nothing cached, retried next refresh
        if (id) ids.set(g.id, id);
      }));
      const all = [...new Set(ids.values())], found = {};
      for (let k = 0; k < all.length; k += 50) Object.assign(found, await assets(all.slice(k, k + 50))); // short URLs, few requests at once
      for (const g of todo) cache[g.id] = { ts: now, images: clean(found[ids.get(g.id)]) };
    } catch (e) {
      console.error('artwork lookup failed', e.message); // offline: keep what we have, retry next refresh
    }
  }
  return games.map((g) => (cache[g.id] ? { ...g, images: { ...cache[g.id].images, ...clean(g.images) } } : g));
}

module.exports = { fill, _test: { findAppId } };
