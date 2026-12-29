// Epic Games Launcher: install manifests (*.item JSON) + catalog cache (base64 JSON) for https box art.
// Playtime is not stored locally; achievements come from Epic's servers (feature 'epic', see ../features.js).
const fs = require('fs');
const path = require('path');

const DATA = path.join(process.env.ProgramData || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data');
const MANIFESTS = path.join(DATA, 'Manifests');

function catalogImages() {
  const byId = new Map();
  try {
    const items = JSON.parse(Buffer.from(fs.readFileSync(path.join(DATA, 'Catalog', 'catcache.bin'), 'utf8'), 'base64').toString('utf8'));
    for (const it of items) {
      const img = Object.fromEntries((it.keyImages || []).map((k) => [k.type, k.url]));
      byId.set(it.id, {
        cover: img.DieselGameBoxTall || img.OfferImageTall,
        hero: img.DieselGameBox || img.Featured || img.OfferImageWide,
        logo: img.DieselGameBoxLogo,
        icon: img.Thumbnail,
      });
    }
  } catch { /* no catalog cache */ }
  return byId;
}

async function scan() {
  let files;
  try { files = fs.readdirSync(MANIFESTS).filter((f) => f.endsWith('.item')); } catch { return []; }
  const images = catalogImages();
  const games = [];
  for (const f of files) {
    let m;
    try { m = JSON.parse(fs.readFileSync(path.join(MANIFESTS, f), 'utf8')); } catch { continue; }
    if (m.bIsIncompleteInstall || !(m.AppCategories || []).includes('games') || m.MainGameAppName && m.MainGameAppName !== m.AppName) continue;
    const img = images.get(m.CatalogItemId) || {};
    games.push({
      id: `epic:${m.AppName}`,
      source: 'epic',
      title: m.DisplayName || m.AppName,
      installed: true,
      launch: {
        type: 'uri',
        target: `com.epicgames.launcher://apps/${encodeURIComponent(m.CatalogNamespace)}%3A${encodeURIComponent(m.CatalogItemId)}%3A${encodeURIComponent(m.AppName)}?action=launch&silent=true`,
      },
      installDir: m.InstallLocation || undefined,
      images: Object.fromEntries(Object.entries(img).filter(([, v]) => v)),
      stats: {},
    });
  }
  return games;
}

// Achievements for the game page / overlay: by the game's sandbox (its CatalogNamespace).
async function details(appName) {
  for (const f of fs.readdirSync(MANIFESTS).filter((x) => x.endsWith('.item'))) {
    let m;
    try { m = JSON.parse(fs.readFileSync(path.join(MANIFESTS, f), 'utf8')); } catch { continue; }
    if (m.AppName === appName) return { achievements: await require('../features').get('epic')?.achievements(m.CatalogNamespace) || [] };
  }
  return {};
}

module.exports = { scan, details, watchPaths: [MANIFESTS] };
