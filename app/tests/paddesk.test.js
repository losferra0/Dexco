'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const Module = require('module');
const load = Module._load, powerMonitor = new EventEmitter();
Module._load = (id, ...a) => (id === 'electron' ? { powerMonitor } : load(id, ...a));
const paddesk = require('../extensions/paddesk/main.js');
Module._load = load;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('pad: fades out to the desktop and back, the line of light with the screen off, waits for the unlock', async () => {
  const log = [];
  let opacity = 1, min = false, dark = false, game = null;
  const win = {
    webContents: { send: (m) => log.push(m) }, isMinimized: () => min, isFocused: () => !min, isDestroyed: () => false,
    minimize: () => { min = true; log.push('minimize'); }, getOpacity: () => opacity, setOpacity: (o) => { opacity = o; },
  };
  const take = () => log.splice(0);
  paddesk.start({
    window: () => win, playing: () => game, hideOverlay() {}, focusWindow: async () => true, showDesktop: async () => log.push('desktop'),
    front: () => { min = false; log.push('front'); }, display: { dark: () => dark, light: () => log.push('light'), warmup: () => 30 },
  });
  paddesk.presence(false); await wait(900);
  assert.deepEqual(take(), ['pad:sleep', 'minimize']); assert.equal(opacity, 1);
  paddesk.presence(true); assert.equal(opacity, 0); await wait(900);
  assert.deepEqual(take(), ['front', 'pad:fade']); assert.equal(opacity, 1);
  dark = true; paddesk.presence(true); await wait(80);
  assert.deepEqual(take(), ['light', 'pad:cover', 'front', 'pad:wake']);
  powerMonitor.emit('lock-screen'); paddesk.presence(true);
  assert.deepEqual(take(), ['light']);
  powerMonitor.emit('unlock-screen'); await wait(80);
  assert.deepEqual(take(), ['pad:cover', 'front', 'pad:wake']);
  game = { away: false }; paddesk.presence(false);
  assert.deepEqual(take(), []);
  game = null; opacity = .3; paddesk.stop();
  assert.equal(opacity, 1); assert.equal(powerMonitor.listenerCount('lock-screen'), 0);
});
