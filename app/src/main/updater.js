// Updates from this repository's GitHub Releases (latest.yml + the installers). Checked at start; the
// launcher asks before installing. Needs the repository to be public: a private feed would need a token in the app.
// NSIS installs update in place (download + silent install + restart). The MSI and unpacked builds can't
// be updated by electron-updater: for them the launcher only offers the release page.
const { app, shell } = require('electron');
const fs = require('fs');
const path = require('path');

const RELEASES = 'https://github.com/losferra0/Dexco/releases/latest';
let updater = null;
let send = () => {};

const viaNsis = () => fs.existsSync(path.join(path.dirname(process.execPath), `Uninstall ${app.getName()}.exe`));
const notes = (n) => (Array.isArray(n) ? n.map((x) => x.note).join('\n') : String(n || ''))
  .replace(/<\/(p|li|h\d)>|<br\s*\/?>/gi, '\n').replace(/<li>/gi, '• ').replace(/<[^>]+>/g, '').replace(/\n{3,}/g, '\n\n').trim();

function init(sendToWindow) {
  send = sendToWindow;
  if (!app.isPackaged) return;
  updater = require('electron-updater').autoUpdater;
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  updater.on('update-available', (i) => send('update:available', { version: i.version, notes: notes(i.releaseNotes), canInstall: viaNsis() }));
  updater.on('update-not-available', () => send('update:none'));
  updater.on('download-progress', (p) => send('update:progress', Math.round(p.percent)));
  updater.on('update-downloaded', () => updater.quitAndInstall(true, true)); // silent install, then reopen
  updater.on('error', (e) => { console.error('[update]', e.message); send('update:error', e.message); });
  checkAtStart();
}
// Dexco opened together with Windows is often there before the network: asked again, less and less often.
async function checkAtStart(delay = 60000) {
  if (!(await check())) setTimeout(checkAtStart, delay, Math.min(delay * 2, 3600000));
}
// False when it could not be read.
async function check() {
  if (!updater) { send('update:none'); return true; }
  return updater.checkForUpdates().then(() => true, (e) => { console.error('[update]', e.message); return false; });
}
function install() {
  if (updater && viaNsis()) updater.downloadUpdate().catch((e) => send('update:error', e.message));
  else shell.openExternal(RELEASES);
}

module.exports = { init, check, install };
