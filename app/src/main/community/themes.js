'use strict';
// Builds the CSS of a community theme and strips anything that could reach the network. Node only.
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const MAX_CSS = 512 * 1024;
const COLOR_RE = /^(#[0-9a-f]{3,8}|[a-z]+|(rgb|hsl)a?\([0-9a-z.,%\s/-]+\))$/i;

// CSS escapes (\68, \000068 , \x) decoded, so "\68ttps://" is seen as "https://".
function decodeEscapes(css) {
  return css.replace(/\\(?:([0-9a-fA-F]{1,6})[ \t\n\r\f]?|(\r\n|[\n\r\f])|([^\n\r\f]))/g, (_m, hex, nl, ch) => {
    if (nl) return '';
    if (ch) return ch;
    const n = parseInt(hex, 16);
    if (!n || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) return '�';
    return String.fromCodePoint(n);
  });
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
  let out = css.replace(/\/\*[\s\S]*?\*\//g, '');
  out = out.replace(/@import\b[^;{}]*;?/gi, '');
  out = out.replace(URL_RE, (m, a, b, c) => (safeRelative(a ?? b ?? c ?? '') ? m : 'none'));
  // image-set() / src(): kept only when every string inside is a safe relative path (their url() were checked above).
  const FN = /(?<![\w-])(?:-webkit-)?image-set\(|(?<![\w-])src\(/gi;
  let m;
  while ((m = FN.exec(out))) {
    const open = m.index + m[0].length - 1;
    const end = closeParen(out, open);
    const inner = end < 0 ? out.slice(open + 1) : out.slice(open + 1, end);
    const strings = [...inner.matchAll(/"([^"]*)"|'([^']*)'/g)].map((x) => x[1] ?? x[2]);
    const bad = end < 0 || strings.some((s) => !safeRelative(s));
    if (bad) {
      out = out.slice(0, m.index) + 'none' + (end < 0 ? '' : out.slice(end + 1));
      FN.lastIndex = m.index + 4;
    }
  }
  return out;
}

function cleanCss(css) {
  let out = decodeEscapes(String(css == null ? '' : css));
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
