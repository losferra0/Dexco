'use strict';
// MP4 files of the clips: one H.264 track and any number of AAC tracks, each with a name. Used by the recorder
// (writes) and by the clip editor (reads, then writes a shorter copy). Reads only what mux() writes.
// track: { kind: 'video' | 'audio', name, scale, desc, width, height, samples: [{ data, dur, key }] }
//   scale: ticks per second of `dur`; desc: avcC (video) or AudioSpecificConfig (audio)
const MP4 = (() => {
  const u8 = (...n) => Uint8Array.from(n);
  const u16 = (n) => u8(n >> 8 & 255, n & 255);
  const u32 = (n) => u8(n >>> 24, n >>> 16 & 255, n >>> 8 & 255, n & 255);
  const str = (s) => new TextEncoder().encode(s);
  function join(parts) {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  }
  const box = (type, ...parts) => { const body = join(parts); return join([u32(body.length + 8), str(type), body]); };
  const list = (nums) => { const out = new Uint8Array(nums.length * 4), v = new DataView(out.buffer); nums.forEach((n, i) => v.setUint32(i * 4, n)); return out; };
  const MATRIX = list([0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000]);
  const MOVIE = 1000; // ticks per second of the movie header

  // Runs of equal values, as stts and stsc want them.
  function runs(values) {
    const out = [];
    for (const v of values) { const last = out[out.length - 1]; if (last && last[1] === v) last[0]++; else out.push([1, v]); }
    return out;
  }
  function entry(t) {
    if (t.kind === 'video') return box('avc1', new Uint8Array(6), u16(1), new Uint8Array(16), u16(t.width), u16(t.height), u32(0x480000), u32(0x480000), u32(0), u16(1), new Uint8Array(32), u16(24), u16(0xffff), box('avcC', t.desc));
    const tag = (id, ...p) => { const b = join(p); return join([u8(id, 0x80, 0x80, 0x80, b.length), b]); };
    const esds = box('esds', u32(0), tag(3, u16(0), u8(0), tag(4, u8(0x40, 0x15, 0, 0, 0), u32(0), u32(0), tag(5, t.desc)), tag(6, u8(2))));
    return box('mp4a', new Uint8Array(6), u16(1), new Uint8Array(8), u16(2), u16(16), u32(0), u32(t.scale * 65536), esds);
  }
  const total = (t) => t.samples.reduce((n, s) => n + s.dur, 0);

  // The file as a list of byte arrays, the header first (so it starts playing at once).
  function mux(tracks) {
    // Chunks: half a second of each track in turn, so no player has to jump around the file.
    const chunks = []; // { t, from, to }
    const pos = tracks.map(() => ({ i: 0, time: 0 }));
    for (let until = 0.5; pos.some((p, k) => p.i < tracks[k].samples.length); until += 0.5) {
      tracks.forEach((t, k) => {
        const p = pos[k], from = p.i;
        while (p.i < t.samples.length && p.time < until * t.scale) p.time += t.samples[p.i++].dur;
        if (p.i > from) chunks.push({ t, from, to: p.i });
      });
    }
    const head = (base) => {
      let at = base;
      for (const c of chunks) { c.at = at; for (let i = c.from; i < c.to; i++) at += c.t.samples[i].data.length; }
      const longest = Math.max(...tracks.map((t) => Math.round(total(t) / t.scale * MOVIE)));
      const traks = tracks.map((t, k) => {
        const mine = chunks.filter((c) => c.t === t), dur = total(t), video = t.kind === 'video';
        const first = tracks.findIndex((x) => x.kind === t.kind) === k; // the others start disabled: players use the first
        const stsc = [];
        mine.forEach((c, i) => { const n = c.to - c.from; if (!stsc.length || stsc[stsc.length - 1][1] !== n) stsc.push([i + 1, n, 1]); });
        const stts = runs(t.samples.map((s) => s.dur));
        const keys = t.samples.flatMap((s, i) => (s.key ? [i + 1] : []));
        return box('trak',
          box('tkhd', u32(first ? 3 : 2), u32(0), u32(0), u32(k + 1), u32(0), u32(Math.round(dur / t.scale * MOVIE)), u32(0), u32(0), u16(0), u16(video ? 0 : 1), u16(video ? 0 : 0x100), u16(0), MATRIX, u32((t.width || 0) * 65536), u32((t.height || 0) * 65536)),
          box('mdia',
            box('mdhd', u32(0), u32(0), u32(0), u32(t.scale), u32(dur), u16(0x55c4), u16(0)),
            box('hdlr', u32(0), u32(0), str(video ? 'vide' : 'soun'), new Uint8Array(12), str(t.name), u8(0)),
            box('minf', video ? box('vmhd', u32(1), new Uint8Array(8)) : box('smhd', u32(0), u32(0)),
              box('dinf', box('dref', u32(0), u32(1), box('url ', u32(1)))),
              box('stbl', box('stsd', u32(0), u32(1), entry(t)),
                box('stts', u32(0), u32(stts.length), list(stts.flat())),
                ...(video ? [box('stss', u32(0), u32(keys.length), list(keys))] : []),
                box('stsc', u32(0), u32(stsc.length), list(stsc.flat())),
                box('stsz', u32(0), u32(0), u32(t.samples.length), list(t.samples.map((s) => s.data.length))),
                box('stco', u32(0), u32(mine.length), list(mine.map((c) => c.at)))))));
      });
      const size = at - base;
      return { bytes: join([box('ftyp', str('isom'), u32(512), str('isomiso2avc1mp41')),
        box('moov', box('mvhd', u32(0), u32(0), u32(0), u32(MOVIE), u32(longest), u32(0x10000), u16(0x100), new Uint8Array(10), MATRIX, new Uint8Array(24), u32(tracks.length + 1)), ...traks),
        u32(size + 8), str('mdat')]) };
    };
    const length = head(0).bytes.length; // the same whatever the offsets are
    return [head(length).bytes, ...chunks.flatMap((c) => c.t.samples.slice(c.from, c.to).map((s) => s.data))];
  }

  // The tracks of a file made by mux(); samples also get their start time `ts`. Throws on anything else.
  function demux(file) {
    const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
    const text = (at, n) => new TextDecoder().decode(file.subarray(at, at + n));
    const kids = (from, to) => {
      const out = [];
      for (let at = from; at + 8 <= to;) { const n = v.getUint32(at); if (n < 8 || at + n > to) throw new Error('mp4: bad box'); out.push({ type: text(at + 4, 4), from: at + 8, to: at + n }); at += n; }
      return out;
    };
    const find = (b, ...path) => path.reduce((x, type) => { const k = kids(x.from, x.to).find((y) => y.type === type); if (!k) throw new Error('mp4: no ' + type); return k; }, b);
    const nums = (b, skip) => { const out = []; for (let at = b.from + skip; at + 4 <= b.to; at += 4) out.push(v.getUint32(at)); return out; };
    const moov = find({ from: 0, to: file.length }, 'moov');
    return kids(moov.from, moov.to).filter((b) => b.type === 'trak').map((trak) => {
      const mdia = find(trak, 'mdia'), hdlr = find(mdia, 'hdlr'), stbl = find(mdia, 'minf', 'stbl');
      const kind = text(hdlr.from + 8, 4) === 'vide' ? 'video' : 'audio', video = kind === 'video';
      const scale = v.getUint32(find(mdia, 'mdhd').from + 12);
      const stsd = find(stbl, 'stsd'), e = { from: stsd.from + 16, to: stsd.to };
      const t = { kind, name: text(hdlr.from + 24, hdlr.to - hdlr.from - 25), scale, samples: [] };
      if (video) {
        t.width = v.getUint16(e.from + 24); t.height = v.getUint16(e.from + 26);
        const c = find({ from: e.from + 78, to: e.to }, 'avcC');
        t.desc = file.slice(c.from, c.to);
      } else {
        const d = find({ from: e.from + 28, to: e.to }, 'esds'); // our descriptors have fixed places: see entry()
        const at = d.from + 4 + 5 + 3 + 5 + 13;
        if (file[at] !== 5) throw new Error('mp4: bad esds');
        t.desc = file.slice(at + 5, at + 5 + file[at + 4]);
      }
      const sizes = nums(find(stbl, 'stsz'), 12), offs = nums(find(stbl, 'stco'), 8), stsc = nums(find(stbl, 'stsc'), 8), stts = nums(find(stbl, 'stts'), 8);
      const keys = video ? new Set(nums(find(stbl, 'stss'), 8)) : null;
      let i = 0, ts = 0, run = 0, left = stts[0];
      offs.forEach((off, c) => {
        let r = 0;
        while (r + 3 < stsc.length && stsc[r + 3] <= c + 1) r += 3;
        for (let n = 0, at = off; n < stsc[r + 1]; n++) {
          while (!left) { run += 2; left = stts[run]; }
          const dur = stts[run + 1];
          if (at + sizes[i] > file.length) throw new Error('mp4: cut short');
          t.samples.push({ data: file.subarray(at, at + sizes[i]), dur, ts, key: keys ? keys.has(i + 1) : true });
          at += sizes[i++]; ts += dur; left--;
        }
      });
      return t;
    });
  }
  return { mux, demux };
})();
if (typeof module !== 'undefined') module.exports = MP4;
