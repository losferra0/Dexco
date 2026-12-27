'use strict';
// UI sounds: real recordings (sounds/*.ogg), one for each kind of action. sfx(name) plays it.
// Turned off with localStorage 'sounds' = '0'.
const SOUNDS = {
  move: 5, // the focus moves: takes of the same soft key, never the same one twice in a row
  step: 3, // a notch: a value, the volume, a clip's cut
  tab: 1, // another tab, category, filter or order
  ok: 1, back: 1, // a button pressed; a "no" or a step back
  open: 1, close: 1, // a page or a card slides in or out
  on: 1, off: 1, // a switch
  fav: 1, install: 1, trash: 1,
  ask: 1, error: 1, // a question; something went wrong
  shot: 1, clip: 1, // a screenshot, a clip or a copy saved
  message: 1, remind: 1, unlock: 1, // notifications
  boot: 1, wake: 1, launch: 1, // in time with their animations
};
const sfx = (() => {
  const takes = {}, last = {};
  let ctx, out;
  // Decoded ahead, so that a click is heard at once; no audio device is opened until the first sound.
  const load = async (file) => new OfflineAudioContext(1, 1, 48000).decodeAudioData(await (await fetch(`sounds/${file}.ogg`)).arrayBuffer());
  for (const [name, n] of Object.entries(SOUNDS)) {
    takes[name] = Array.from({ length: n }, (_, i) => load(n > 1 ? name + (i + 1) : name));
    for (const p of takes[name]) p.catch((e) => console.error('[sound]', name, e));
  }
  return async (name) => {
    if (localStorage.getItem('sounds') === '0') return;
    try {
      const n = SOUNDS[name];
      const i = last[name] = n > 1 ? ((last[name] ?? 0) + 1 + Math.floor(Math.random() * (n - 1))) % n : 0;
      const buffer = await takes[name][i];
      if (!ctx) { ctx = new AudioContext(); out = ctx.createGain(); out.connect(ctx.destination); }
      if (ctx.state === 'suspended') ctx.resume();
      out.gain.value = 0.5 * (Number(localStorage.getItem('soundVolume') ?? 100) / 100);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      if (n > 1) src.playbackRate.value = 0.97 + Math.random() * 0.06;
      src.connect(out);
      src.start();
    } catch { /* audio unavailable */ }
  };
})();
