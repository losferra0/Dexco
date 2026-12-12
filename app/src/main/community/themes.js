'use strict';
// Builds the CSS of a community theme and strips anything that could reach the network. Node only.
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const MAX_CSS = 512 * 1024;
const COLOR_RE = /^(#[0-9a-f]{3,8}|[a-z]+|(rgb|hsl)a?\([0-9a-z.,%\s/-]+\))$/i;

// Drops every declaration, rule or at-rule that has a backslash anywhere (CSS escapes can hide "url(" or "https:"
// from the checks, and Chromium may decode them again). The rest of the stylesheet stays; no backslash survives.
function dropEscaped(css) {
  const out = [];
  let i = 0;
  const n = css.length;
  while (i < n) {
    let j = i, q = null, depth = 0, end = -1, kind = '';
    for (; j < n; j++) {
      const c = css[j];
      if (q) { if (c === '\\') j++; else if (c === q) q = null; continue; }
      if (c === '\\') { j++; continue; }
      if (c === '"' || c === "'") q = c;
      else if (c === '(') depth++;
      else if (c === ')') depth = Math.max(0, depth - 1);
      else if (depth === 0 && (c === ';' || c === '{' || c === '}')) { end = j; kind = c; break; }
    }
    if (end < 0) { const rest = css.slice(i); if (!rest.includes('\\')) out.push(rest); break; }
    const head = css.slice(i, end);
    if (kind === ';') { if (!head.includes('\\')) out.push(head + ';'); i = end + 1; }
    else if (kind === '}') { i = end + 1; } // stray "}": dropped
    else {
      // block: find its matching "}"
      let d = 0, k = end, qq = null;
      for (; k < n; k++) {
        const c = css[k];
        if (qq) { if (c === '\\') k++; else if (c === qq) qq = null; continue; }
        if (c === '\\') { k++; continue; }
        if (c === '"' || c === "'") qq = c;
        else if (c === '{') d++;
        else if (c === '}' && --d === 0) break;
      }
      const body = css.slice(end + 1, Math.min(k, n));
      if (!head.includes('\\')) out.push(head + '{' + dropEscaped(body) + '}');
      i = k + 1;
    }
  }
  return out.join('\n');
}

// Safe = a relative path with no "..", no scheme (http:, data:, C:), not rooted (/ or \), no control characters.
function safeRelative(p) {
  const v = String(p).trim();
  if (!v || /[\u0000-\u001f]/.test(v)) return false;
  if (v.startsWith('#')) return true; // fragment only, e.g. an SVG filter reference
  if (/^[a-z][a-z0-9+.-]*:/i.test(v) || /^[/\\]/.test(v)) return false;
  return !v.split(/[/\\]/).includes('..');
}

// The value of a url() in a stylesheet: safeRelative, and no quotes, parentheses or whitespace inside (those
// can only come from a broken or crafted token, never from a plain file name in a theme).
const safeUrlValue = (v) => !/["'()\s]/.test(v) && safeRelative(v);

const WS = /[ \t\n\r\f]/;

// End of the CSS string starting at s[i] (a quote): after the closing quote, or at the newline that ends a bad
// string (CSS strings cannot span lines). No backslashes reach this point (dropEscaped).
function strEnd(s, i) {
  const q = s[i];
  for (let j = i + 1; j < s.length; j++) {
    const c = s[j];
    if (c === q) return j + 1;
    if (c === '\n' || c === '\r' || c === '\f') return j;
  }
  return s.length;
}

// Index of the ")" closing the "(" at `open`, skipping strings; -1 if unbalanced.
function closeParen(s, open) {
  let depth = 0;
  for (let i = open; i < s.length;) {
    const c = s[i];
    if (c === '"' || c === "'") { i = strEnd(s, i); continue; }
    if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return i;
    i++;
  }
  return -1;
}

// Walks `s` outside strings, the way Chromium tokenizes it; visit(s, i) may return [end, text] to replace
// s[i..end) (and continue after it).
function rewrite(s, visit) {
  let out = '', last = 0, i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '"' || c === "'") { i = strEnd(s, i); continue; }
    const r = visit(s, i);
    if (r) { out += s.slice(last, i) + r[1]; i = last = Math.max(r[0], i + 1); continue; }
    i++;
  }
  return out + s.slice(last);
}

// The url(...) starting at s[i] ("url(" in any case), read like Chromium: url("x") / url('x') is a function
// with one string, anything else up to the first ")" is a url token. { end, value, ok }; ok is false for
// anything but one plain value (url modifiers, a string that does not close, a missing ")").
function readUrl(s, i) {
  let j = i + 4;
  while (j < s.length && WS.test(s[j])) j++;
  const q = s[j];
  if (q === '"' || q === "'") {
    const e = strEnd(s, j);
    const closed = e - 1 > j && s[e - 1] === q;
    let k = e;
    while (k < s.length && WS.test(s[k])) k++;
    if (closed && s[k] === ')') return { end: k + 1, value: s.slice(j + 1, e - 1), ok: true };
    const c = closeParen(s, i + 3);
    return { end: c < 0 ? s.length : c + 1, value: '', ok: false };
  }
  const k = s.indexOf(')', j);
  if (k < 0) return { end: s.length, value: '', ok: false };
  return { end: k + 1, value: s.slice(j, k).replace(/[ \t\n\r\f]+$/, ''), ok: true };
}
const isUrl = (s, i) => (s[i] === 'u' || s[i] === 'U') && s.slice(i, i + 4).toLowerCase() === 'url(';

// url(...) outside strings -> fn(value) (text to put in its place); broken ones become none.
const mapUrls = (s, fn) => rewrite(s, (t, i) => {
  if (!isUrl(t, i)) return null;
  const u = readUrl(t, i);
  return [u.end, u.ok ? fn(u.value, t.slice(i, u.end)) : 'none'];
});

const NAME_BEFORE = /[\w\u0080-\uffff-]/;
const FN_RE = /^(?:-[a-z]+-)?(image-set|cross-fade|src|image|element|paint)\(/i;
const NUM = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[+-]?\\d+)?';
const ARGS_OK = {
  'image-set': new RegExp(`^(?:[\\s,]|${NUM}(?:x|dppx|dpi|dpcm)(?![\\w%-]))*$`, 'i'),
  'cross-fade': new RegExp(`^(?:[\\s,]|${NUM}%(?![\\w%-]))*$`, 'i'),
  src: /^\s*$/,
};
// A url() already checked (only those are left when this runs) and image-set's type("mime/type").
const OK_URL = /url\(\s*(?:"[^"'()\s]*"|'[^"'()\s]*'|[^"'()\s]+)\s*\)/gi;
const TYPE = /(?<![\w-])type\(\s*(?:"[\w.+/-]*"|'[\w.+/-]*')\s*\)/gi;

function stripOnce(css) {
  // A comment separates tokens, it must not glue them.
  let out = rewrite(css, (s, i) => {
    if (s[i] !== '/' || s[i + 1] !== '*') return null;
    const e = s.indexOf('*/', i + 2);
    return [e < 0 ? s.length : e + 2, ' '];
  });
  // @import, up to its ";" (or the next block)
  out = rewrite(out, (s, i) => {
    if (s[i] !== '@' || !/^@import(?![\w-])/i.test(s.slice(i, i + 8))) return null;
    let depth = 0, k = i;
    while (k < s.length) {
      const c = s[k];
      if (c === '"' || c === "'") { k = strEnd(s, k); continue; }
      if (c === '(') depth++;
      else if (c === ')') depth = Math.max(0, depth - 1);
      else if (depth === 0 && (c === '{' || c === '}')) break;
      else if (depth === 0 && c === ';') { k++; break; }
      k++;
    }
    return [k, ''];
  });
  out = mapUrls(out, (v, orig) => (safeUrlValue(v) ? orig : 'none'));
  // image-set(), src() and cross-fade() can turn a string (or a var() holding one) into a request, so their
  // arguments are an allowlist: url(...) (checked above), resolutions, type("mime/type") in image-set,
  // percentages in cross-fade, commas and whitespace. Anything else (strings, var(), env(), attr(), nested
  // functions) drops the whole function. image(), element() and paint() always become none.
  out = rewrite(out, (s, i) => {
    if (i > 0 && NAME_BEFORE.test(s[i - 1])) return null;
    const m = FN_RE.exec(s.slice(i, i + 32));
    if (!m) return null;
    const kind = m[1].toLowerCase();
    const end = closeParen(s, i + m[0].length - 1);
    if (end < 0) return [s.length, 'none'];
    let rest = s.slice(i + m[0].length, end).replace(OK_URL, ' ');
    if (kind === 'image-set') rest = rest.replace(TYPE, ' ');
    return ARGS_OK[kind] && ARGS_OK[kind].test(rest) ? [end + 1, s.slice(i, end + 1)] : [end + 1, 'none'];
  });
  return out;
}

function cleanCss(css) {
  let out = dropEscaped(String(css == null ? '' : css));
  // Removing a piece can join the text around it into a new construct: repeat until nothing changes.
  for (let i = 0; i < 10; i++) {
    const next = stripOnce(out);
    if (next === out) return out;
    out = next;
  }
  return '';
}

const cleanColor = (v) => (typeof v === 'string' && COLOR_RE.test(v.trim()) ? v.trim() : null);

// { accent, bg } when the theme sets its own colors, otherwise null (the game's colors apply).
function fixedColors(pkg) {
  const c = pkg?.ok && pkg.manifest?.colors;
  if (!c || c.mode !== 'fixed') return null;
  const accent = cleanColor(c.accent), bg = cleanColor(c.bg);
  return accent && bg ? { accent, bg } : null;
}

// Absolute path of a file declared by the theme, only if it stays inside the theme folder.
function inside(dir, rel) {
  if (typeof rel !== 'string' || !safeRelative(rel) || rel.startsWith('#')) return null;
  const root = path.resolve(dir), full = path.resolve(root, rel);
  return full.toLowerCase().startsWith((root + path.sep).toLowerCase()) ? full : null;
}

function themeCss(pkg) {
  if (!pkg || !pkg.ok) return '';
  const m = pkg.manifest || {}, colors = m.colors || {};
  let head = '';
  const vars = [];
  const font = inside(pkg.dir, m.font);
  if (font) {
    head = `@font-face{font-family:"Dexco Theme";src:url("${pathToFileURL(font).href}")}\n`;
    vars.push('--font:"Dexco Theme",system-ui,sans-serif');
  }
  if (colors.mode === 'fixed') {
    const a = cleanColor(colors.accent), b = cleanColor(colors.bg);
    if (a) vars.push(`--accent:${a}`);
    if (b) vars.push(`--bg:${b}`);
  }
  const fg = cleanColor(colors.fg);
  if (fg) vars.push(`--fg:${fg}`);
  const root = vars.length ? `:root{${vars.join(';')}}\n` : '';

  let body = '';
  const cssFile = inside(pkg.dir, m.css);
  if (cssFile) {
    try {
      if (fs.statSync(cssFile).size <= MAX_CSS) {
        body = mapUrls(cleanCss(fs.readFileSync(cssFile, 'utf8')), (rel) => {
          if (rel.startsWith('#')) return `url("${rel}")`;
          const abs = inside(path.dirname(cssFile), rel);
          return abs && inside(pkg.dir, path.relative(pkg.dir, abs)) ? `url("${pathToFileURL(abs).href}")` : 'none';
        });
      }
    } catch { /* missing or unreadable css: the colors still apply */ }
  }
  return head + root + body;
}

module.exports = { cleanCss, themeCss, fixedColors };
