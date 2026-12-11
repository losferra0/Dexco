// Medal.tv (clipping app) integration: the current game's clips and screenshots from Medal's folders,
// and saving a clip/screenshot by pressing Medal's own hotkeys (Medal has no public API for that).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

// shortcut: Medal's default library folder; read Medal's "ClipFolder" setting if people move it.
const ROOT = path.join(os.homedir(), 'Videos', 'Medal');
const installed = () => fs.existsSync(path.join(process.env.LOCALAPPDATA || '', 'Medal', 'Medal.exe'));

// Medal names folders after the game, without symbols: "Tom Clancys Rainbow Six Siege".
const norm = (s) => String(s).normalize('NFKD').replace(/[^a-z0-9]/gi, '').toLowerCase();
function gameFolder(kind, title) {
  const dir = path.join(ROOT, kind);
  try {
    const want = norm(title);
    const hit = fs.readdirSync(dir).find((d) => norm(d) === want);
    return hit && path.join(dir, hit);
  } catch { return null; }
}

function files(dir, exts) {
  if (!dir) return [];
  try {
    return fs.readdirSync(dir).filter((f) => exts.includes(path.extname(f).toLowerCase()))
      .map((f) => { const p = path.join(dir, f); return { path: p, time: fs.statSync(p).mtimeMs }; });
  } catch { return []; }
}

// Newest first: { type: 'clip' | 'shot', url, thumb, time }.
function media(title, limit = 60) {
  const thumb = (p) => { const t = path.join(ROOT, 'Thumbnails', path.parse(p).name + '.jpg'); return fs.existsSync(t) ? pathToFileURL(t).href : null; };
  const clips = files(gameFolder('Clips', title), ['.mp4', '.webm', '.mkv']).map((f) => ({ type: 'clip', url: pathToFileURL(f.path).href, thumb: thumb(f.path), time: f.time }));
  const shots = files(gameFolder('Screenshots', title), ['.png', '.jpg', '.jpeg', '.webp']).map((f) => ({ type: 'shot', url: pathToFileURL(f.path).href, thumb: pathToFileURL(f.path).href, time: f.time }));
  return [...clips, ...shots].sort((a, b) => b.time - a.time).slice(0, limit);
}

module.exports = { installed, media };
