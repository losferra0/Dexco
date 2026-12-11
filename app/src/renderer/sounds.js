'use strict';
// UI sounds, synthesized with Web Audio (no audio files). sfx('move' | 'ok' | 'back' | 'tab' | 'boot' | 'launch' | 'error' | 'unlock' | 'remind').
// Turned off with localStorage 'sounds' = '0'.
const sfx = (() => {
  let ctx, out;
  // Master: soft low-pass (no harsh highs) -> gentle compressor, plus a short synthetic room reverb.
  const audio = () => {
    if (!ctx) {
      ctx = new AudioContext();
      out = ctx.createGain(); out.gain.value = 0.5;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 7000;
      const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 3;
      const verb = ctx.createConvolver(), wet = ctx.createGain(); wet.gain.value = 0.22;
      const len = ctx.sampleRate * 1.1, ir = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3; }
      verb.buffer = ir;
      out.connect(lp).connect(comp).connect(ctx.destination);
      lp.connect(verb).connect(wet).connect(comp);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  };
  // One tone: frequency glide f0 -> f1, quick attack, exponential decay.
  function tone(f0, f1, dur, vol, type = 'sine', delay = 0, attack = 0.006) {
    const c = audio(), t = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out);
    o.start(t); o.stop(t + dur + 0.02);
  }
  // Soft bell: fundamental with quieter, faster-dying overtones (glassy UI chime).
  function bell(f, dur, vol, delay = 0) {
    tone(f, f, dur, vol, 'sine', delay);
    tone(f * 2, f * 2, dur * 0.6, vol * 0.28, 'sine', delay);
    tone(f * 3.01, f * 3.01, dur * 0.35, vol * 0.1, 'sine', delay);
  }
  // Filtered noise: a short click (UI ticks) or a sweep (launch whoosh).
  function noise(dur, vol, f0, f1, q = 1.2, delay = 0) {
    const c = audio(), t = c.currentTime + delay;
    const buf = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = buf;
    f.type = 'bandpass'; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.004, dur / 3) + (dur > 0.2 ? dur * 0.5 : 0)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(out);
    src.start(t);
  }
  const SOUNDS = {
    move: () => { noise(0.03, 0.05, 4200, 3000, 2.5); tone(1900, 1500, 0.04, 0.025); },
    tab: () => { noise(0.035, 0.05, 3000, 2200, 2); tone(1250, 1350, 0.06, 0.035, 'triangle'); },
    ok: () => { bell(880, 0.22, 0.07); bell(1319, 0.32, 0.06, 0.055); },
    back: () => { bell(988, 0.18, 0.055); bell(659, 0.26, 0.05, 0.05); },
    error: () => { tone(220, 170, 0.16, 0.09, 'triangle'); tone(200, 150, 0.2, 0.08, 'triangle', 0.12); },
    boot: () => { [523, 659, 784, 1047, 1319].forEach((f, i) => bell(f, 1.2 - i * 0.12, 0.05, i * 0.08)); tone(131, 131, 1.6, 0.05, 'sine', 0, 0.3); },
    unlock: () => { [784, 988, 1175, 1568, 1976].forEach((f, i) => bell(f, 0.7 - i * 0.06, 0.06, i * 0.06)); noise(0.6, 0.02, 6000, 9000, 0.8, 0.25); },
    message: () => { bell(1047, 0.2, 0.06); bell(1397, 0.32, 0.055, 0.075); noise(0.03, 0.03, 5000, 4000, 2); },
    remind: () => { bell(659, 0.5, 0.07); bell(880, 0.7, 0.06, 0.2); },
    launch: () => { noise(0.9, 0.1, 250, 3800); [392, 523, 659, 784].forEach((f, i) => bell(f, 0.9, 0.05, 0.3 + i * 0.07)); tone(98, 98, 1.2, 0.06, 'sine', 0.3, 0.05); },
  };
  return (name) => {
    if (localStorage.getItem('sounds') === '0') return;
    try { audio(); out.gain.value = 0.5 * (Number(localStorage.getItem('soundVolume') ?? 100) / 100); SOUNDS[name]?.(); } catch { /* audio unavailable */ }
  };
})();
