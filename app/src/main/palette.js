// Theme colors from a game's artwork: a vivid accent and a dark background of the same hue.
const { nativeImage, net } = require('electron');

// pixels: BGRA buffer (nativeImage.toBitmap). Returns { accent, bg } as CSS hsl() strings.
function fromBitmap(px) {
  const bins = Array.from({ length: 12 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
  for (let i = 0; i + 3 < px.length; i += 4) {
    const b = px[i] / 255, g = px[i + 1] / 255, r = px[i + 2] / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    const s = max ? d / max : 0;
    if (s < 0.3 || max < 0.25) continue; // skip greys and near-black
    let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
    const bin = bins[Math.floor(h / 30) % 12], w = s * max;
    bin.w += w; bin.r += r * w; bin.g += g * w; bin.b += b * w;
  }
  const best = bins.reduce((a, c) => (c.w > a.w ? c : a));
  if (best.w < 2) return { accent: 'hsl(220 10% 82%)', bg: 'hsl(220 8% 8%)' }; // grey artwork
  const [h, s] = hsl(best.r / best.w, best.g / best.w, best.b / best.w);
  const hue = Math.round(h);
  return { accent: `hsl(${hue} ${Math.round(Math.max(55, s))}% 62%)`, bg: `hsl(${hue} ${Math.round(Math.min(40, s * 0.5))}% 8%)` };
}

function hsl(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return [0, 0, l * 100];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s * 100, l * 100];
}

const cache = new Map();
async function palette(url) {
  if (!url) return null;
  if (!cache.has(url)) {
    cache.set(url, (async () => {
      try {
        const img = url.startsWith('file:')
          ? nativeImage.createFromPath(decodeURIComponent(new URL(url).pathname).replace(/^\/(\w:)/, '$1'))
          : nativeImage.createFromBuffer(Buffer.from(await (await net.fetch(url)).arrayBuffer()));
        if (img.isEmpty()) return null;
        return fromBitmap(img.resize({ width: 24, height: 24 }).toBitmap());
      } catch { return null; }
    })());
  }
  return cache.get(url);
}

module.exports = { palette, fromBitmap };
