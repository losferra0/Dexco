// Tells whether a game is running. Steam reports its running app in the registry;
// for the other stores we look for a process whose exe lives in the game's install folder.
const { execFile, spawn } = require('child_process');
const path = require('path');

const run = (cmd, args, timeout = 8000) => new Promise((resolve) => {
  execFile(cmd, args, { encoding: 'utf8', windowsHide: true, timeout }, (err, out) => resolve(err ? '' : out));
});

async function steamRunningAppId() {
  const out = await run('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'RunningAppID']);
  const m = out.match(/RunningAppID\s+REG_DWORD\s+0x([0-9a-f]+)/i);
  return m ? String(parseInt(m[1], 16)) : '0';
}

// Returns an async () => boolean for the game, or null when there is no way to tell.
function detector(game) {
  if (game.source === 'steam') {
    const appid = game.id.split(':')[1];
    return async () => (await steamRunningAppId()) === appid;
  }
  // The helper reads the path of processes that Get-Process may not (e.g. running as administrator), and is faster.
  if (game.installDir) return async () => Number(await helper(game, 'count')) > 0;
  return null;
}

// Closes the game like Alt+F4 (it quits its own way: games that save on exit save), and if it is still
// there after `grace` ms, force-stops every process running from its install folder.
// Returns 'closed' | 'killed' | 'failed' (protected processes, e.g. some anti-cheats, refuse to stop).
async function killGame(game, grace = 10000) {
  if (!game.installDir) return 'failed';
  const count = async () => Number(await helper(game, 'count')) || 0;
  if (await helper(game, 'close') !== '0') {
    for (let t = 0; t < grace / 500; t++) { await wait(500); if (!(await count())) return 'closed'; }
  }
  for (let i = 0; i < 3; i++) {
    console.log(`[game] arresto forzato: ${await helper(game, 'kill')} processi`);
    await wait(800);
    if (!(await count())) return 'killed';
  }
  return 'failed';
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Native helper (src/main/native/glhelper.cs): per-game audio mute and window focus.
// Packaged builds run it from app.asar.unpacked, since an exe inside the asar archive cannot start.
const HELPER = path.join(__dirname, 'native', 'glhelper.exe').replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);
const helper = async (game, ...args) => (game.installDir ? (await run(HELPER, [args[0], path.resolve(game.installDir), ...args.slice(1)])).trim() : '');
const setMuted = (game, on) => helper(game, 'mute', on ? '1' : '0');
// For when Dexco is quitting: detached, or Windows kills the helper together with Dexco (see freezeGame) and remembers the mute.
const unmuteAtQuit = (game) => {
  if (!game.installDir) return;
  const child = spawn(HELPER, ['mute', path.resolve(game.installDir), '0'], { detached: true, windowsHide: true, stdio: 'ignore' });
  child.on('error', () => { /* nothing more to try */ });
  child.unref();
};
const focusGame = async (game) => (await helper(game, 'focus')) === '1';
// The game's main window: { id: its handle or null, front: whether it is in the foreground }.
const gameWindow = async (game) => { const [id, front] = (await helper(game, 'win')).split(' '); return { id: id && id !== '0' ? id : null, front: front === '1' }; };
const isForeground = async (game) => (await helper(game, 'isfg')) === '1';
const hasWindow = async (game) => (await helper(game, 'haswin')) === '1';
const getVolume = async (game) => { const v = parseInt(await helper(game, 'getvol'), 10); return Number.isFinite(v) && v >= 0 ? v : null; };
const setVolume = (game, pct) => helper(game, 'vol', String(Math.round(pct)));
// Pauses the game's processes (never for games with an anti-cheat: see glhelper AntiCheat). Returns the
// function that resumes them, or null when none could be paused. The helper stays alive while the game is
// paused and resumes it when its stdin closes: on our request, or because Dexco crashed or was killed.
async function freezeGame(game) {
  // detached: libuv puts other children in a job that Windows kills together with Dexco.
  const child = spawn(HELPER, ['hold', path.resolve(game.installDir)], { detached: true, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  const gone = new Promise((r) => { child.on('error', () => r(null)); child.on('exit', r); });
  child.stdin.on('error', () => { /* already gone */ });
  const resume = async () => {
    child.stdin.end();
    // The helper did not do it (stuck, or killed by someone else): resume the game from here.
    if (await Promise.race([gone, wait(3000)]) !== 0) { child.kill(); await helper(game, 'resume'); }
  };
  const held = await Promise.race([new Promise((r) => child.stdout.once('data', (d) => r(Number(d) || 0))), gone.then(() => 0), wait(8000).then(() => 0)]);
  if (held > 0) return resume;
  await resume();
  return null;
}
// Reads the whole install folder (slow on big games). No clear "0" counts as yes: pausing could get the player kicked.
const hasAntiCheat = async (game) => (await run(HELPER, ['anticheat', path.resolve(game.installDir)], 120000)).trim() !== '0';
// Shows the desktop, as Win+D. A paused game can't minimize itself: hiding only Dexco would leave the game on screen.
const showDesktop = () => run(HELPER, ['desktop']);
// Foreground for one of our windows when Windows refuses BrowserWindow.focus() (the game had it).
const focusWindow = async (bw) => {
  const b = bw.getNativeWindowHandle();
  return (await run(HELPER, ['fghwnd', String(b.length >= 8 ? b.readBigUInt64LE(0) : b.readUInt32LE(0))]))?.trim?.() === '1';
};

// Brings the game to the front while it starts. Its real window may come long after the first process, or
// replace a splash or a launcher: every new main window is brought to the front once. A window that has been
// in front is then left alone (the person may Alt+Tab away), unless our own launcher is what covers it.
// o: { look(): gameWindow, focus(): bool, minimize(), ours(): launcher focused, active(): go on, busy(): not now, pause() }
async function followWindow(o) {
  let id, seen, tries = 0;
  while (o.active()) {
    if (!o.busy()) {
      const w = await o.look();
      if (!o.active()) return;
      if (w.id !== id) { id = w.id; tries = 0; }
      if (w.front) seen = id;
      else if (!o.busy() && (id !== seen || o.ours()) && tries < (id ? 10 : 1)) {
        tries++;
        // Windows refused, or no window yet: our black screen must not stay over whatever the game shows.
        if (!id || !(await o.focus())) { o.minimize(); if (id) await o.focus(); }
      }
    }
    await o.pause();
  }
}

// Puts the launcher in front of a running game and makes sure it stays there: some games take the front back
// as soon as they lose it. True once it kept the front through two pauses in a row, false when the game won.
// o: { focus(): bool, stolen(): the game is in front, active(): go on, pause() }
async function takeFront(o) {
  for (let tries = 0, held = 0; tries < 10 && o.active(); tries++) {
    const got = await o.focus();
    await o.pause();
    held = got && !(await o.stolen()) ? held + 1 : 0;
    if (held === 2) return true;
  }
  return false;
}

const pressKey = async (combo) => { await run(HELPER, ['key', combo]); };
module.exports = { pressKey, detector, killGame, setMuted, unmuteAtQuit, focusGame, gameWindow, followWindow, takeFront, isForeground, hasWindow, getVolume, setVolume, focusWindow, showDesktop, freezeGame, hasAntiCheat, HELPER };
