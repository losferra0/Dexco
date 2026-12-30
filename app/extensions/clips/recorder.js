'use strict';
// Hidden page that keeps the last seconds of the running game, already encoded, in memory (see main.js).
// All times are ms on performance.now(), minus the pauses: a paused game leaves no hole in the clip.
const RATE = 48000, FRAME = 1024, BLOCK = 960; // audio: samples per second, per AAC frame, per block of the helper
const KEY_MS = 500; // a key frame every half second: a clip can be cut there without encoding it again
const NAMES = ['Mix', 'Game', 'Discord', 'Microphone'];

// ---------- time ----------
const pauses = []; // { from, to }, to = Infinity while paused
function active(at) { // null inside a pause
  let lost = 0;
  for (const p of pauses) { if (at < p.from) break; if (at < p.to) return null; lost += p.to - p.from; }
  return at - lost;
}
const now = () => { const at = performance.now(); return active(at) ?? active(pauses[pauses.length - 1].from - 0.001); };

// What goes in a clip of `ms` ending at `end`: from the key frame that starts it, all tracks on the same time.
// video: [{ ts, key, data }], audio: [[{ ts, data }]], loud: last time each audio track was not silent.
function cut(video, audio, loud, end, ms) {
  const half = FRAME / RATE * 500, from = end - ms;
  const sound = audio[0]?.length && audio[0][0].ts > from ? audio[0][0].ts - half : -Infinity; // no picture from before the sound began
  const keys = video.flatMap((c, i) => (c.key && c.ts >= sound && c.ts <= end ? [i] : []));
  if (!keys.length) return null;
  const first = keys.filter((i) => video[i].ts <= from).pop() ?? keys[0];
  // A picture that never changes sends no frames: its key frame may be minutes old, and is shown from the clip's start.
  const start = Math.max(video[first].ts, from - KEY_MS), clip = video.slice(first).filter((c) => c.ts <= end);
  const at = (c) => Math.round((Math.max(c.ts, start) - start) * 90); // 90 kHz ticks
  const samples = clip.map((c, i) => ({ data: c.data, key: c.key, dur: Math.max(1, i + 1 < clip.length ? at(clip[i + 1]) - at(c) : Math.round(Math.max(16, end - Math.max(c.ts, start)) * 90)) }));
  const tracks = audio.map((list, k) => ({ kind: 'audio', name: NAMES[k], scale: RATE, k, samples: list.filter((c) => c.ts >= start - half && c.ts < end).map((c) => ({ data: c.data, dur: FRAME, key: true })) }))
    .filter((x) => x.samples.length && (x.k === 0 || loud[x.k] >= start));
  return { samples, tracks };
}
if (typeof module !== 'undefined') module.exports = { cut };
else {
  const L = window.launcher;
  let seconds = 30;
  const video = [], audio = NAMES.map(() => []), loud = NAMES.map(() => -Infinity);
  let vdesc = null, size = null, adesc = null;
  function forget(before) {
    // Up to the key frame that starts the oldest clip still possible.
    let i = -1;
    video.forEach((c, k) => { if (c.key && c.ts <= before) i = k; });
    if (i > 0) video.splice(0, i);
  }
  const bytes = (chunk) => { const b = new Uint8Array(chunk.byteLength); chunk.copyTo(b); return b; };

  // ---------- video ----------
  let run = 0; // the capture going on; an older one stops by itself
  let shot = null; // latest frame, for a screenshot
  let sink = null; // where the helper's pictures go
  // What encodes the frames of one capture. put(f, us): the frame and its own time; false when it can't go on.
  function encoder(me) {
    let enc, offset = Infinity, last = -1, key = -Infinity;
    return {
      close() { if (enc && enc.state !== 'closed') enc.close(); },
      put(f, us) {
        const w = f.displayWidth & ~1, h = f.displayHeight & ~1;
        if (enc?.state === 'closed') return false; // graphics driver restarted: main starts us again
        if (!enc || size.w !== w || size.h !== h) {
          enc?.close();
          size = { w, h }; vdesc = null; video.length = 0; key = -Infinity;
          enc = new VideoEncoder({
            output: (c, meta) => {
              if (me !== run) return;
              if (meta?.decoderConfig?.description) vdesc = new Uint8Array(meta.decoderConfig.description.slice(0));
              video.push({ ts: c.timestamp / 1000, key: c.type === 'key', data: bytes(c) });
              if (c.type === 'key') forget(c.timestamp / 1000 - seconds * 1000);
            },
            error: (e) => console.error('[clip] video', e.message),
          });
          enc.configure({ codec: 'avc1.64002a', width: w, height: h, bitrate: 12e6, framerate: 60, hardwareAcceleration: 'prefer-hardware', latencyMode: 'realtime', avc: { format: 'avc' } });
          L.recState(true);
        }
        // The frame's own clock is steadier than its arrival; the quickest arrival ties the two together.
        offset = Math.min(offset, performance.now() - us / 1000);
        const ts = active(us / 1000 + offset);
        if (ts != null && ts > last && enc.encodeQueueSize < 8) {
          const g = new VideoFrame(f, { timestamp: Math.round(ts * 1000), visibleRect: { x: f.visibleRect.x, y: f.visibleRect.y, width: w, height: h } });
          const isKey = ts - key >= KEY_MS - 4;
          if (isKey) key = ts;
          enc.encode(g, { keyFrame: isKey });
          last = ts;
          shot?.close(); shot = g;
        }
        return true;
      },
    };
  }
  function stopped(me) { if (me === run) L.recState(false); } // the window went away: main looks for the next one

  // Chromium's own capture, where the helper can't.
  async function start(source) {
    const me = ++run, e = encoder(me);
    sink?.close(); sink = null;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: source, maxWidth: 1920, maxHeight: 1080, maxFrameRate: 60 } } });
      const reader = new MediaStreamTrackProcessor({ track: stream.getVideoTracks()[0] }).readable.getReader();
      while (me === run) {
        const { value: f, done } = await reader.read();
        if (done) break;
        const ok = e.put(f, f.timestamp);
        f.close();
        if (!ok) break;
      }
    } catch (x) { console.error('[clip] capture', x.message); }
    stream?.getTracks().forEach((x) => x.stop());
    e.close();
    stopped(me);
  }

  // The helper's pictures (see class Video in glhelper.cs). Each is drawn at the size of the clip: its texture is
  // needed for the next ones, and can't wait for the encoder.
  let canvas = null;
  function pictures(on) {
    const me = on ? ++run : run;
    sink?.close();
    if (!on) { if (sink) { sink = null; stopped(me); } return; }
    sink = encoder(me);
  }
  L.onPicture((f, us) => {
    if (!sink) return;
    const k = Math.min(1, 1920 / f.displayWidth, 1080 / f.displayHeight), w = Math.round(f.displayWidth * k), h = Math.round(f.displayHeight * k);
    if (canvas?.canvas.width !== w || canvas.canvas.height !== h) canvas = new OffscreenCanvas(w, h).getContext('2d', { alpha: false });
    canvas.drawImage(f, 0, 0, w, h);
    const g = new VideoFrame(canvas.canvas, { timestamp: us });
    const ok = sink.put(g, us);
    g.close();
    if (!ok) pictures(false);
  });

  // ---------- audio ----------
  let encoders = null, fed = 0, base = 0, t0 = null, blocks = 0, rest = new Uint8Array(0);
  function audioStart() { // the helper starts (again): what follows begins with its clock
    t0 = null; blocks = 0; rest = new Uint8Array(0);
  }
  function open(at) {
    base = at; fed = 0;
    encoders = NAMES.map((_, k) => {
      let n = 0;
      const enc = new AudioEncoder({
        output: (c, meta) => {
          if (meta?.decoderConfig?.description) adesc = new Uint8Array(meta.decoderConfig.description.slice(0));
          audio[k].push({ ts: base + n++ * FRAME / RATE * 1000, data: bytes(c) });
        },
        error: (e) => console.error('[clip] audio', e.message),
      });
      enc.configure({ codec: 'mp4a.40.2', sampleRate: RATE, numberOfChannels: 2, bitrate: 160000 });
      return enc;
    });
  }
  function feed(tracks, frames) {
    tracks.forEach((data, k) => {
      const a = new AudioData({ format: 's16', sampleRate: RATE, numberOfFrames: frames, numberOfChannels: 2, timestamp: Math.round((base * RATE / 1000 + fed) * 1e6 / RATE), data });
      encoders[k].encode(a); a.close();
    });
    fed += frames;
  }
  function audioData(d) {
    const all = new Uint8Array(rest.length + d.length); all.set(rest); all.set(d, rest.length);
    let at = 0;
    if (t0 == null) { if (all.length < 8) { rest = all; return; } t0 = new DataView(all.buffer).getFloat64(0, true) - performance.timeOrigin; at = 8; }
    const size = BLOCK * 4;
    for (; at + size * 3 <= all.length; at += size * 3) {
      const ts = active(t0 + blocks++ * BLOCK / RATE * 1000);
      if (ts == null) continue;
      if (!encoders) open(ts);
      let gap = Math.round((ts - base) * RATE / 1000) - fed;
      if (gap < -BLOCK * 2) continue; // already covered
      if (gap > RATE * 130) { // silent for longer than any clip: start over, nothing before can be in one
        encoders.forEach((e) => { if (e.state !== 'closed') e.close(); });
        for (const list of audio) list.length = 0;
        open(ts); gap = 0;
      }
      if (gap > BLOCK * 2) feed(NAMES.map(() => new Int16Array(gap * 2)), gap);
      const src = [0, 1, 2].map((k) => new Int16Array(all.slice(at + k * size, at + (k + 1) * size).buffer));
      const mix = new Int16Array(BLOCK * 2);
      src.forEach((s, k) => {
        let peak = 0;
        for (let i = 0; i < s.length; i++) { mix[i] = Math.max(-32768, Math.min(32767, mix[i] + s[i])); if (Math.abs(s[i]) > peak) peak = Math.abs(s[i]); }
        if (peak > 64) loud[k + 1] = ts;
      });
      feed([mix, ...src], BLOCK);
      const old = ts - seconds * 1000 - 2000; // here and not with the pictures: they may not come for a while
      for (const list of audio) { let n = 0; while (n < list.length && list[n].ts < old) n++; if (n > 50) list.splice(0, n); }
    }
    rest = all.slice(at);
  }

  // ---------- saving ----------
  async function save(kind) {
    let out = null;
    try {
      if (kind === 'shot') {
        if (shot) { const c = new OffscreenCanvas(shot.displayWidth, shot.displayHeight); c.getContext('2d').drawImage(shot, 0, 0); out = await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer(); }
      } else {
        const end = now();
        await new Promise((r) => setTimeout(r, 400)); // the sound comes 200 ms late
        const c = vdesc && cut(video, audio, loud, end, seconds * 1000);
        if (c) out = await new Blob(MP4.mux([{ kind: 'video', name: 'Video', scale: 90000, desc: vdesc, width: size.w, height: size.h, samples: c.samples }, ...c.tracks.map((x) => ({ ...x, desc: adesc }))])).arrayBuffer();
      }
    } catch (e) { console.error('[clip] save', e.message); }
    L.recFile(out);
  }

  L.onRec((type, d) => {
    if (type === 'start') { seconds = d.seconds; start(d.source); }
    else if (type === 'pictures') { if (d) seconds = d; pictures(!!d); }
    else if (type === 'audio-start') audioStart();
    else if (type === 'audio') audioData(d);
    else if (type === 'seconds') seconds = d;
    else if (type === 'save') save(d);
    else if (type === 'pause') {
      const last = pauses[pauses.length - 1], at = performance.now();
      if (d && last?.to !== Infinity) pauses.push({ from: at, to: Infinity });
      else if (!d && last?.to === Infinity) last.to = at;
    }
  });
}
