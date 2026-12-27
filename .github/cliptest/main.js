// Records the fake game with the app's own clips.js, saves a clip, prints its frame rate.
const { app, BrowserWindow, ipcMain, screen } = require('electron');
const fs = require('fs'), path = require('path');
const A = process.env.APPDIR, name = process.env.NAME, out = process.env.OUT;
const say = (...a) => { const l = a.join(' '); console.log(l); fs.appendFileSync(path.join(out, name + '.txt'), l + '\n'); };
app.setPath('videos', path.join(out, name)); fs.mkdirSync(path.join(out, name), { recursive: true });
app.on('web-contents-created', (_e, w) => { w.on('console-message', (e) => say('page:', e.message)); w.on('preload-error', (_x, _p, e) => say('preload', e.message)); });
const err = console.error; console.error = (...a) => { say('ERR', ...a); };
function stats(b) {
  const i = b.indexOf('stts'); const n = b.readUInt32BE(i + 8); let frames = 0, t = 0, max = 0; const h = {};
  for (let k = 0; k < n; k++) { const c = b.readUInt32BE(i + 12 + k * 8), d = b.readUInt32BE(i + 16 + k * 8); frames += c; t += c * d; max = Math.max(max, d); const ms = Math.round(d / 90); h[ms] = (h[ms] || 0) + c; }
  return `${frames} frames in ${(t / 90000).toFixed(2)} s = ${(frames / t * 90000).toFixed(1)} fps, gaps(ms:count) ${JSON.stringify(h)}`;
}
for (const x of (process.env.SW || '').split(' ').filter(Boolean)) app.commandLine.appendSwitch(...x.split('='));
app.on('child-process-gone', (_e, d) => say('GONE', JSON.stringify(d)));
// No graphics card here: note what reaches the encoder, then use a software one if there is one.
const PATCH = `(() => { const V = VideoEncoder, seen = window.__seen = []; let real = null, dead = false;
window.VideoEncoder = class { constructor(o) { this.o = o; this.state = 'unconfigured'; this.v = new V({ output: o.output, error: (e) => { dead = true; console.log('soft encoder: ' + e.message); } }); }
 get encodeQueueSize() { return 0; }
 configure(c) { this.state = 'configured'; console.log('configure ' + c.width + 'x' + c.height); try { this.v.configure({ ...c, hardwareAcceleration: 'no-preference' }); } catch (e) { dead = true; console.log('soft ' + e.message); } }
 encode(f, x) { seen.push(f.timestamp); window.__last = [f.format, f.codedWidth, f.codedHeight]; if (!dead && this.v.encodeQueueSize < 8) this.v.encode(f, x); }
 close() { this.state = 'closed'; if (this.v.state !== 'closed') this.v.close(); } }; })()`;
app.on('web-contents-created', (_e, w) => w.on('dom-ready', () => { if (w.getURL().includes('recorder')) { page = w; w.executeJavaScript(PATCH); } }));
let page = null; app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  say('gpu', JSON.stringify(app.getGPUFeatureStatus()), 'hz', screen.getPrimaryDisplay().displayFrequency); say('MEM start', JSON.stringify(app.getAppMetrics().map((m) => m.type + ':' + Math.round(m.memory.workingSetSize / 1024))));
  const clips = require(path.join(A, 'src/main/clips.js'));
  clips.start({ getSettings: () => ({ clipSeconds: 10 }), notify() {} });
  clips.session({ game: { id: 'x:1', title: 'Fake', installDir: process.env.GAMEDIR } });
  for (let i = 0; i < 30 && !clips.info().live; i++) await new Promise((r) => setTimeout(r, 1000));
  say('live', clips.info().live);
  await new Promise((r) => setTimeout(r, 13000));
  const seen = await page.executeJavaScript('__seen'), last = await page.executeJavaScript('__last'); const gaps = {};
  seen.slice(1).forEach((x, i) => { const g = Math.round((x - seen[i]) / 1000); gaps[g] = (gaps[g] || 0) + 1; });
  say('SEEN', name, seen.length, 'frames', ((seen.length - 1) / (seen.at(-1) - seen[0]) * 1e6).toFixed(1), 'fps', JSON.stringify(gaps), JSON.stringify(last));
  say('shot', await clips.capture('shot')); say('clip', await clips.capture('clip'));
  for (const f of fs.readdirSync(path.join(out, name), { recursive: true })) if (f.endsWith('.mp4')) say('RESULT', name, stats(fs.readFileSync(path.join(out, name, f))));
  for (const f of fs.readdirSync(path.join(out, name), { recursive: true })) if (f.endsWith('.png')) { const im = require('electron').nativeImage.createFromPath(path.join(out, name, f)), s = im.getSize(), b = im.toBitmap(), o = (s.width * (s.height - 20) + 20) * 4; say('SHOT', name, s.width + 'x' + s.height, 'corner BGR', b[o], b[o + 1], b[o + 2]); }
  const helpers = () => { try { return require('child_process').execSync('tasklist /fi "imagename eq glhelper.exe" /fo csv /nh', { encoding: 'utf8' }).split('\n').filter((l) => l.includes('glhelper')).length; } catch { return -1; } };
  for (const c of name === 'new' ? ['small', 'min', 'max', 'end'] : []) {
    const a = await page.executeJavaScript('__seen.length'); if (c !== 'end') fs.writeFileSync(process.env.CMD, c);
    await new Promise((r) => setTimeout(r, 4000)); const ok = await clips.capture('clip');
    say('STEP', c, 'frames in 4 s', (await page.executeJavaScript('__seen.length')) - a, 'live', clips.info().live, 'saved', ok, JSON.stringify(await page.executeJavaScript('__last')), 'helpers', helpers());
  }
  for (const f of fs.readdirSync(path.join(out, name), { recursive: true }).slice(-4)) if (f.endsWith('.mp4')) say('STEPCLIP', f.slice(-24), stats(fs.readFileSync(path.join(out, name, f))));
  say('CPU', JSON.stringify(app.getAppMetrics().map((m) => m.type + ':' + m.cpu.percentCPUUsage.toFixed(0) + '%/' + Math.round(m.memory.workingSetSize / 1024) + 'MB')));
  clips.stop(); await new Promise((r) => setTimeout(r, 1500)); if (name === 'new') say('helpers after stop', helpers()); app.exit(0);
}).catch((e) => { say('FATAL', e.stack); app.exit(1); });
