// Tells whether a game is running. Steam reports its running app in the registry;
// for the other stores we look for a process whose exe lives in the game's install folder.
const { execFile } = require('child_process');
const path = require('path');

const run = (cmd, args) => new Promise((resolve) => {
  execFile(cmd, args, { encoding: 'utf8', windowsHide: true, timeout: 8000 }, (err, out) => resolve(err ? '' : out));
});

async function steamRunningAppId() {
  const out = await run('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'RunningAppID']);
  const m = out.match(/RunningAppID\s+REG_DWORD\s+0x([0-9a-f]+)/i);
  return m ? String(parseInt(m[1], 16)) : '0';
}

async function processPaths() {
  const out = await run('powershell', ['-NoProfile', '-NonInteractive', '-Command', 'Get-Process | Where-Object Path | ForEach-Object Path']);
  return out.split(/\r?\n/).map((s) => s.trim().toLowerCase()).filter(Boolean);
}

// Returns an async () => boolean for the game, or null when there is no way to tell.
function detector(game) {
  if (game.source === 'steam') {
    const appid = game.id.split(':')[1];
    return async () => (await steamRunningAppId()) === appid;
  }
  if (game.installDir) {
    const dir = path.resolve(game.installDir).toLowerCase().replace(/[\\/]*$/, path.sep);
    return async () => (await processPaths()).some((p) => p.startsWith(dir));
  }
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
const focusGame = async (game) => (await helper(game, 'focus')) === '1';
const isForeground = async (game) => (await helper(game, 'isfg')) === '1';
const hasWindow = async (game) => (await helper(game, 'haswin')) === '1';
const getVolume = async (game) => { const v = parseInt(await helper(game, 'getvol'), 10); return Number.isFinite(v) && v >= 0 ? v : null; };
const setVolume = (game, pct) => helper(game, 'vol', String(Math.round(pct)));
// Pause/resume the game's processes (never for games with an anti-cheat: see glhelper AntiCheat).
const freezeGame = async (game, on) => Number(await helper(game, 'freeze', on ? '1' : '0')) || 0;
const hasAntiCheat = async (game) => (await helper(game, 'anticheat')) === '1';
const pressKey = async (combo) => { await run(HELPER, ['key', combo]); };
// Foreground for one of our windows when Windows refuses BrowserWindow.focus() (the game had it).
const focusWindow = async (bw) => {
  const b = bw.getNativeWindowHandle();
  return (await run(HELPER, ['fghwnd', String(b.length >= 8 ? b.readBigUInt64LE(0) : b.readUInt32LE(0))]))?.trim?.() === '1';
};

module.exports = { detector, killGame, setMuted, focusGame, isForeground, hasWindow, getVolume, setVolume, pressKey, focusWindow, freezeGame, hasAntiCheat };
