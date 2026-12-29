const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { cleanCss, themeCss, fixedColors } = require('../src/main/community/themes');

test('cleanCss removes remote urls however they are written', () => {
  const bad = [
    'a{background:url(https://x.com/a.png)}',
    'a{background:url( "//x.com/a" )}',
    'a{background:url(HTTPS://x)}',
    '@import "y.css";\na{color:red}',
    'a{background:image-set("https://x.com/a.png" 1x)}',
    'a{background:url(\\68ttps://x.com)}',
    'a{background:url("\\000068ttps://x.com")}',
    'a{background:-webkit-image-set(url(https://x.com/a.png) 1x)}',
    'a{background:url(data:image/png;base64,AAAA)}',
    'a{background:url(C:/x.png)}',
  ];
  for (const css of bad) {
    const out = cleanCss(css);
    assert.ok(!/x\.com|y\.css|https?:|data:|C:/i.test(out), `kept something remote: ${css} -> ${out}`);
  }
});

test('cleanCss keeps relative urls and drops ones that climb out', () => {
  assert.ok(cleanCss('a{background:url(img/a.png)}').includes('img/a.png'));
  assert.ok(cleanCss('a{background:url("img/a.png")}').includes('img/a.png'));
  assert.ok(cleanCss('a{background:image-set(url(img/a.png) 1x)}').includes('img/a.png'));
  assert.ok(!cleanCss('a{background:image-set("img/a.png" 1x)}').includes('img/a.png'));
  assert.ok(!cleanCss('a{background:url(../a.png)}').includes('a.png'));
  assert.ok(!cleanCss('a{background:url(img/../../a.png)}').includes('a.png'));
  assert.ok(!cleanCss('a{background:url(/a.png)}').includes('a.png'));
});

test('cleanCss strips unsafe parts and keeps the rest', () => {
  const out = cleanCss('@import "y.css";\na{color:red;background:url(https://x.com/a.png)}\nb{color:blue}');
  assert.ok(out.includes('color:red') && out.includes('b{color:blue}'));
});

test('themeCss: fixed colors and game mode', () => {
  const pkg = (colors, extra = {}) => ({ ok: true, dir: os.tmpdir(), manifest: { colors, ...extra } });
  const fixed = themeCss(pkg({ mode: 'fixed', accent: '#ff2bd6', bg: '#0b0614', fg: '#f5f0ff' }));
  assert.ok(fixed.includes('--accent:#ff2bd6') && fixed.includes('--bg:#0b0614') && fixed.includes('--fg:#f5f0ff'));
  const game = themeCss(pkg({ mode: 'game', accent: '#ff2bd6', bg: '#0b0614', fg: '#f5f0ff' }));
  assert.ok(!game.includes('--accent') && !game.includes('--bg') && game.includes('--fg:#f5f0ff'));
  assert.strictEqual(themeCss({ ok: false, dir: os.tmpdir(), manifest: {} }), '');
  assert.deepStrictEqual(fixedColors(pkg({ mode: 'fixed', accent: '#ff2bd6', bg: '#0b0614' })), { accent: '#ff2bd6', bg: '#0b0614' });
  assert.strictEqual(fixedColors(pkg({ mode: 'game', accent: '#ff2bd6', bg: '#0b0614' })), null);
});

test('themeCss: rejects hostile color values', () => {
  const out = themeCss({ ok: true, dir: os.tmpdir(), manifest: { colors: { mode: 'fixed', accent: 'red;}a{background:url(https://x.com)', bg: '#000' } } });
  assert.ok(!out.includes('x.com'));
});

test('themeCss: font, css file and relative urls become file:/// inside the theme folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dexco-theme-'));
  fs.writeFileSync(path.join(dir, 'theme.css'), 'a{background:url(img/a.png)} @import "z.css"; b{background:url(https://x.com/q)}');
  const out = themeCss({ ok: true, dir, manifest: { font: 'fonts/Dummy.woff2', css: 'theme.css', colors: { mode: 'game' } } });
  assert.ok(/@font-face/.test(out) && /file:\/\/\/.*fonts\/Dummy\.woff2/.test(out));
  assert.ok(/url\("file:\/\/\/[^"]*img\/a\.png"\)/.test(out));
  assert.ok(!/x\.com|z\.css/.test(out));
  const esc = themeCss({ ok: true, dir, manifest: { font: '../evil.woff2', css: '../theme.css', colors: { mode: 'game' } } });
  assert.ok(!/evil/.test(esc) && !/@font-face/.test(esc));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('cleanCss: escapes are dropped, never decoded', () => {
  for (const css of ['a{background:u\\5c 72l(https://x.com/a.png)}', 'a{background:image-set("h\\5c 74tps://x.com/b.png" 1x)}']) {
    const out = cleanCss(css);
    assert.ok(!/x\.com/.test(out) && !out.includes('\\'), out);
  }
  const out = cleanCss('a{content:"\\""}\nb{color:red}\n.md\\:flex{color:blue}\nc{color:green;d:e\\f}');
  assert.ok(!out.includes('\\') && !out.includes('content'));
  assert.ok(out.includes('b{color:red}') && out.includes('color:green') && !out.includes('blue'));
});

test('themeCss: url() inside image-set() points into the theme folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dexco-theme-'));
  fs.writeFileSync(path.join(dir, 'theme.css'), 'a{background:image-set(url(img/c.png) 1x)} b{background:image-set("img/c.png" 1x)}');
  const out = themeCss({ ok: true, dir, manifest: { css: 'theme.css', colors: { mode: 'game' } } });
  assert.ok(/image-set\(url\("file:\/\/\/[^"]*img\/c\.png"\) 1x\)/.test(out), out);
  assert.strictEqual((out.match(/img\/c\.png/g) || []).length, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('cleanCss: image-set/src/cross-fade arguments are an allowlist (no var(), strings or other functions)', () => {
  const bad = [
    'body{--u:"https://evil.example/x.png";background-image:image-set(var(--u) 1x)}',
    'body{--u:"https://evil.example/x.png";background-image:-webkit-image-set(var(--u))}',
    'body{background-image:cross-fade("https://evil.example/x.png", url(a.png), 50%)}',
    'body{--u:"https://evil.example/x.png";background-image:-webkit-cross-fade(var(--u), url(a.png), 50%)}',
    'body{--u:"https://evil.example/x.png";background-image:src(var(--u))}',
    'body{background-image:image-set(env(x) 1x)}',
    'body{background-image:image-set(attr(data-u) 1x)}',
    'body{background-image:IMAGE-SET(url(a.png) 1x, "https://evil.example/y.png" 2x)}',
    'body{background-image:cross-fade(image-set(var(--u) 1x), url(a.png))}',
  ];
  for (const css of bad) {
    const out = cleanCss(css);
    assert.ok(!/(image-set|cross-fade|src)\(/i.test(out), `kept the function: ${css} -> ${out}`);
    assert.ok(!/var\(|env\(|attr\(/.test(out.replace(/--u:[^;]*;/, '')), out);
  }
});

test('cleanCss: allowed image-set/cross-fade arguments survive', () => {
  for (const css of [
    'a{background:image-set(url(a.png) 1x, url(b.png) 2dppx, url(c.png) 192dpi)}',
    'a{background:image-set(url(a.avif) type("image/avif"), url(a.png) type(\'image/png\'))}',
    'a{background:-webkit-cross-fade(url(a.png), url(b.png), 30%)}',
    'a{background:cross-fade(url(a.png) 25%, url(b.png))}',
  ]) assert.strictEqual(cleanCss(css), css);
  assert.ok(!cleanCss('a{background:cross-fade(url(a.png), url(b.png), 30x)}').includes('cross-fade'));
  assert.ok(!cleanCss('a{background:image-set(url(a.png) 50%)}').includes('image-set'));
  assert.ok(!cleanCss('a{background:cross-fade(url(a.png) type("image/png"))}').includes('cross-fade'));
});

test('cleanCss: strings and url tokens are read like Chromium reads them (no desync)', () => {
  const bad = [
    // a "url(" inside a type() string used to hide the bare remote string that follows it
    `a{background-image:image-set(url(a.png) type("url("), 'https://evil.example/x.png' 1x, url(b.png) type(")"))}`,
    'a{background-image:url("https://evil.example/x" x)}',
    'a{background-image:url( "https://evil.example/x" crossorigin(anonymous))}',
    'a{background-image:url(a.png"https://evil.example/x")}',
    'a{background-image:url(a b https://evil.example/x)}',
    'a{background-image:image-set(url(a.png) type("image/\npng"), "https://evil.example/x.png" 2x)}',
    'a{background-image:image-set(url(a.png) type("image/png;https://evil.example") 1x)}',
    'a{content:"x\n";background:url(https://evil.example/x)}',
    'a{content:"/*";background:url(https://evil.example/x);content:"*/"}',
    'a{background:url(x/*)} b{background:url(https://evil.example/x)} c{x:url(*/)}',
    '@import "a;b" ; @import url(https://evil.example/x);',
    'a{background:image(url(a.png), "https://evil.example/x.png")}',
    'a{background:image("https://evil.example/x.png")}',
    'a{background:element(#evil)}',
    'a{background:paint(evil, "https://evil.example/x.png")}',
    'a{background:-webkit-image("https://evil.example/x.png")}',
  ];
  for (const css of bad) {
    const out = cleanCss(css);
    assert.ok(!/evil\.example/.test(out), `kept something remote: ${css} -> ${out}`);
    assert.ok(!/(?<![\w-])(?:-webkit-)?(?:image|element|paint)\(/i.test(out), `kept image()/element()/paint(): ${out}`);
  }
});

test('cleanCss: url values with quotes, parentheses or spaces become none, plain ones stay', () => {
  assert.strictEqual(cleanCss('a{background:url("a b.png")}'), 'a{background:none}');
  assert.strictEqual(cleanCss("a{background:url('a(1).png')}"), 'a{background:none}');
  assert.strictEqual(cleanCss('a{background:url( img/a.png )}'), 'a{background:url( img/a.png )}');
  assert.strictEqual(cleanCss('a{content:"url(https://x)"}'), 'a{content:"url(https://x)"}'); // only text
  assert.strictEqual(cleanCss('a{filter:url(#f)}'), 'a{filter:url(#f)}');
});

test('themeCss: urls inside strings are left alone (only text), real ones point into the theme folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dexco-theme-'));
  fs.writeFileSync(path.join(dir, 'theme.css'), 'a{content:"url(img/a.png) url(https://evil.example/x)"} b{background:url(img/a.png)} c{filter:url(#f)}');
  const out = themeCss({ ok: true, dir, manifest: { css: 'theme.css', colors: { mode: 'game' } } });
  assert.ok(out.includes('content:"url(img/a.png) url(https://evil.example/x)"'), out);
  assert.ok(/b\{background:url\("file:\/\/\/[^"]*img\/a\.png"\)\}/.test(out), out);
  assert.ok(out.includes('c{filter:url("#f")}'), out);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('official themes: every one in the Marketplace is complete and survives the sanitizer', () => {
  const { readPackage } = require('../src/main/community/manifest');
  const features = require('../src/main/features');
  features.init({ getSettings: () => ({}), files: { sweep() {} } });
  const themes = features.list().filter((f) => f.theme);
  assert.ok(themes.length);
  for (const f of themes) {
    const pkg = readPackage('theme', path.join(__dirname, '..', 'extensions', f.id));
    assert.ok(pkg.ok, pkg.error);
    assert.strictEqual(pkg.name, f.name);
    assert.ok(fixedColors(pkg));
    const css = themeCss(pkg);
    assert.doesNotMatch(css, /url\(none|: none center/);
    const files = [...css.matchAll(/url\("(file:[^"]+)"\)/g)].map((m) => require('url').fileURLToPath(m[1]));
    assert.strictEqual(files.length, fs.readFileSync(path.join(pkg.dir, 'theme.css'), 'utf8').split('url(').length - 1);
    for (const p of files) assert.ok(fs.existsSync(p), p);
  }
});
