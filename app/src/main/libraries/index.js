// Every .js file in this folder (except index.js) is a library module:
//   module.exports = { scan: async () => Game[], watchPaths?: string[] }
const fs = require('fs');
const path = require('path');

const modules = fs.readdirSync(__dirname)
  .filter((f) => f.endsWith('.js') && f !== 'index.js')
  .map((f) => ({ name: path.basename(f, '.js'), ...require(path.join(__dirname, f)) }));

async function scanAll() {
  const results = await Promise.all(modules.map(async (m) => {
    try {
      return (await m.scan()) || [];
    } catch (e) {
      console.error(`[libraries] ${m.name} scan failed:`, e.message);
      return [];
    }
  }));
  const byId = new Map();
  for (const g of results.flat()) if (g?.id && !byId.has(g.id)) byId.set(g.id, g);
  return [...byId.values()].sort((a, b) => a.title.localeCompare(b.title));
}

// Calls onChange (debounced) when any module's watchPaths change.
function watch(onChange) {
  let timer;
  const fire = () => { clearTimeout(timer); timer = setTimeout(onChange, 3000); };
  for (const p of modules.flatMap((m) => m.watchPaths || [])) {
    try { fs.watch(p, fire).on('error', () => { /* its drive was unplugged, or the folder deleted */ }); } catch { /* path missing: launcher not installed */ }
  }
}

// Optional per-module `details(nativeId)` for the game page; {} when the source has none.
async function details(id) {
  const i = id.indexOf(':');
  const m = modules.find((x) => x.name === id.slice(0, i));
  try { return (await m?.details?.(id.slice(i + 1))) || {}; } catch (e) { console.error(`[libraries] details ${id}:`, e.message); return {}; }
}

module.exports = { scanAll, watch, details, sources: modules.map((m) => m.name) };
