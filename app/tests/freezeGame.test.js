'use strict';
// freezeGame against a stand-in for glhelper.exe that logs what it does: `hold` prints how many processes
// it paused, waits for its stdin to close and resumes them.
const { test } = require('node:test');
const assert = require('node:assert');
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const FAKE = `const fs = require('fs'), [log, held, cmd] = process.argv.slice(1), say = (s) => fs.appendFileSync(log, s + ' ');
if (cmd === 'resume' || cmd === 'mute') say(cmd);
else { say('hold'); process.stdout.write(held); if (held !== '0') process.stdin.resume().on('end', () => { say('resumed'); process.exit(0); }); }`;

// Loads running.js with the helper replaced by the stand-in.
const RUNNING = path.join(__dirname, '..', 'src', 'main', 'running.js');
function load(log, held) {
  const { spawn, execFile } = cp, args = (a) => ['-e', FAKE, log, held, ...a], children = [];
  cp.spawn = (_exe, a, o) => { const c = spawn(process.execPath, args(a), o); children.push(c, o); return c; };
  cp.execFile = (_exe, a, o, cb) => execFile(process.execPath, args(a), o, cb);
  delete require.cache[RUNNING];
  const m = require(RUNNING);
  Object.assign(cp, { spawn, execFile });
  return { freezeGame: m.freezeGame, unmuteAtQuit: m.unmuteAtQuit, children };
}
const newLog = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dexco-freeze-')), 'log');
const read = (log) => fs.readFileSync(log, 'utf8').trim();
const game = { installDir: os.tmpdir() };

if (process.argv[2] === 'child') { // the "Dexco" that gets killed below
  load(process.argv[3], '2').freezeGame(game).then(() => process.stdout.write('paused'));
  setInterval(() => {}, 1000);
} else {
  test('freezeGame: paused until resumed', async () => {
    const log = newLog(), { freezeGame, children } = load(log, '2');
    const resume = await freezeGame(game);
    assert.strictEqual(read(log), 'hold');
    assert.strictEqual(children[1].detached, true); // or Windows kills the helper together with Dexco
    await resume();
    assert.strictEqual(read(log), 'hold resumed');
  });

  test('freezeGame: nothing could be paused', async () => {
    const log = newLog();
    assert.strictEqual(await load(log, '0').freezeGame(game), null);
  });

  test('freezeGame: helper killed meanwhile, the game is resumed anyway', async () => {
    const log = newLog(), { freezeGame, children } = load(log, '2');
    const resume = await freezeGame(game);
    children[0].kill('SIGKILL');
    await resume();
    assert.strictEqual(read(log), 'hold resume');
  });

  test('unmuteAtQuit: the helper outlives Dexco', async () => {
    const log = newLog(), { unmuteAtQuit, children } = load(log, '0');
    unmuteAtQuit(game);
    assert.strictEqual(children[1].detached, true); // or Windows kills it before it did anything
    await new Promise((r) => children[0].on('exit', r));
    assert.strictEqual(read(log), 'mute');
    unmuteAtQuit({}); // no folder: nothing was muted
  });

  test('freezeGame: Dexco killed while the game is paused', async () => {
    const log = newLog();
    const dexco = cp.spawn(process.execPath, [__filename, 'child', log], { stdio: ['ignore', 'pipe', 'inherit'] });
    await new Promise((r) => dexco.stdout.once('data', r));
    assert.strictEqual(read(log), 'hold');
    dexco.kill('SIGKILL');
    for (let i = 0; i < 100 && read(log) === 'hold'; i++) await new Promise((r) => setTimeout(r, 50));
    assert.strictEqual(read(log), 'hold resumed');
  });
}
