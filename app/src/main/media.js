// The clips and screenshots on disk: Dexco's own (Videos\Dexco\<game>) and those made with Medal.
const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fileURLToPath, pathToFileURL } = require('url');

// shortcut: Medal's default library folder; read Medal's "ClipFolder" setting if people move it.
const ROOT = path.join(os.homedir(), 'Videos', 'Medal');

// Medal names folders after the game, without symbols: "Tom Clancys Rainbow Six Siege".
const norm = (s) => String(s).normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
function gameFolder(kind, title) {
  const dir = path.join(ROOT, kind);
  try {
    const want = norm(title);
    const hit = want && fs.readdirSync(dir).find((d) => norm(d) === want);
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

// { type: 'clip' | 'shot', url, thumb, time }
function medal(title) {
  const thumb = (p) => { const t = path.join(ROOT, 'Thumbnails', path.parse(p).name + '.jpg'); return fs.existsSync(t) ? pathToFileURL(t).href : null; };
  const clips = files(gameFolder('Clips', title), ['.mp4', '.webm', '.mkv']).map((f) => ({ type: 'clip', url: pathToFileURL(f.path).href, thumb: thumb(f.path), time: f.time }));
  const shots = files(gameFolder('Screenshots', title), ['.png', '.jpg', '.jpeg', '.webp']).map((f) => ({ type: 'shot', url: pathToFileURL(f.path).href, thumb: pathToFileURL(f.path).href, time: f.time }));
  return [...clips, ...shots];
}


const root = () => path.join(app.getPath('videos'), 'Dexco');
const folder = (title) => path.join(root(), String(title).replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 100) || 'Game');
// The path behind a file:// address the page sent, only when it is one of our clips or screenshots.
function own(url) {
  let p;
  try { p = path.resolve(fileURLToPath(String(url))); } catch { return null; }
  return p.toLowerCase().startsWith(root().toLowerCase() + path.sep) && ['.mp4', '.png'].includes(path.extname(p).toLowerCase()) ? p : null;
}
// Newest first: { type: 'clip' | 'shot', url, thumb, time, own }; own ones can be edited and deleted (while the
// feature 'clips' is installed: `editable`). Medal's are only ever read.
function media(title, editable, limit = 400) {
  const dir = folder(title);
  const url = (f) => pathToFileURL(f.path).href;
  return [
    ...files(dir, ['.mp4']).map((f) => ({ type: 'clip', url: url(f), thumb: null, time: f.time, own: editable })),
    ...files(dir, ['.png']).map((f) => ({ type: 'shot', url: url(f), thumb: url(f), time: f.time, own: editable })),
    ...medal(title),
  ].sort((a, b) => b.time - a.time).slice(0, limit);
}
// Written under another name first: a full disk never leaves half a clip in the list. Not synchronous: the
// pictures of the clip being recorded go through this process, and would stop meanwhile.
async function write(dir, name, ext, data) {
  fs.mkdirSync(dir, { recursive: true });
  let file = path.join(dir, name + ext);
  for (let n = 2; fs.existsSync(file) || fs.existsSync(file + '.tmp'); n++) file = path.join(dir, `${name} (${n})${ext}`);
  try { await fs.promises.writeFile(file + '.tmp', data); await fs.promises.rename(file + '.tmp', file); } catch (e) { fs.rmSync(file + '.tmp', { force: true }); throw e; }
  return pathToFileURL(file).href;
}

module.exports = { root, folder, own, write, media };
