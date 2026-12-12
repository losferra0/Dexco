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

const URL_RE = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*?))\s*\)/gi;

// Index of the ")" closing the "(" at `open`, skipping quoted strings; -1 if unbalanced.
function closeParen(s, open) {
  let depth = 0, q = null;
  for (let i = open; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return i;
  }
  return -1;
}

function stripOnce(css) {
  let out = css.replace(/\/\*[\s\S]*?\*\//g, ' '); // a comment separates tokens, it must not glue them
  out = out.replace(/@import\b[^;{}]*;?/gi, '');
  out = out.replace(URL_RE, (m, a, b, c) => (safeRelative(a ?? b ?? c ?? '') ? m : 'none'));
  // image-set(), src() and cross-fade() can turn a string (or a var() holding one) into a request, so their
  // arguments are an allowlist: url(...) (checked above), resolutions, type("...") in image-set, percentages in
  // cross-fade, commas and whitespace. Anything else (strings, var(), env(), attr(), nested functions) drops the
  // whole function.
  const FN = /(?<![\w-])(?:-webkit-)?(image-set|cross-fade)\(|(?<![\w-])(src)\(/gi;
  let m;
  while ((m = FN.exec(out))) {
    const kind = (m[1] || m[2]).toLowerCase();
    const open = m.index + m[0].length - 1;
    const end = closeParen(out, open);
    let rest = end < 0 ? '' : out.slice(open + 1, end).replace(URL_RE, ' ');
    if (kind === 'image-set') rest = rest.replace(/(?<![\w-])type\(\s*(?:"[^"]*"|'[^']*')\s*\)/gi, ' ');
    const num = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[+-]?\\d+)?';
    const unit = kind === 'image-set' ? '(?:x|dppx|dpi|dpcm)' : kind === 'cross-fade' ? '%' : null;
    const ok = end >= 0 && new RegExp(`^(?:[\\s,]|${unit ? num + unit + '(?![\\w%-])' : '(?!)'})*$`, 'i').test(rest);
    if (!ok) {
      out = out.slice(0, m.index) + 'none' + (end < 0 ? '' : out.slice(end + 1));
      FN.lastIndex = m.index + 4;
    }
  }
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
        body = cleanCss(fs.readFileSync(cssFile, 'utf8')).replace(URL_RE, (full, a, b, c) => {
          const rel = a ?? b ?? c ?? '';
          if (rel.trim().startsWith('#')) return full;
          const abs = inside(path.dirname(cssFile), rel.trim());
          return abs && inside(pkg.dir, path.relative(pkg.dir, abs)) ? `url("${pathToFileURL(abs).href}")` : 'none';
        });
      }
    } catch { /* missing or unreadable css: the colors still apply */ }
  }
  return head + root + body;
}

module.exports = { cleanCss, themeCss, fixedColors };
