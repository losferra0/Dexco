const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const P = require('../src/main/community/panelUtil');

const dir = path.join(os.tmpdir(), 'dexco-panel', 'panel-demo');
const inDir = pathToFileURL(path.join(dir, 'panel.html')).href;

test('panelUrlOk: https only, file inside the folder in smoke runs only', () => {
  assert.strictEqual(P.panelUrlOk('https://chat.example.com/app'), true);
  assert.strictEqual(P.panelUrlOk('HTTPS://chat.example.com/'), true);
  assert.strictEqual(P.panelUrlOk('http://chat.example.com/'), false);
  assert.strictEqual(P.panelUrlOk('https://user:pw@chat.example.com/'), false);
  assert.strictEqual(P.panelUrlOk('javascript:alert(1)'), false);
  assert.strictEqual(P.panelUrlOk('not a url'), false);
  assert.strictEqual(P.panelUrlOk(null), false);
  assert.strictEqual(P.panelUrlOk(inDir, { dir }), false); // not in smoke
  assert.strictEqual(P.panelUrlOk(inDir, { smoke: true, dir }), true);
  assert.strictEqual(P.panelUrlOk(pathToFileURL(path.join(dir, '..', 'other', 'x.html')).href, { smoke: true, dir }), false);
  assert.strictEqual(P.panelUrlOk(pathToFileURL(dir).href, { smoke: true, dir }), false); // the folder itself
  assert.strictEqual(P.panelUrlOk(inDir, { smoke: true }), false); // no folder given
  assert.strictEqual(P.panelUrlOk('file://server/share/panel.html', { smoke: true, dir }), false); // UNC
});

test('navAllowed: same host and subdomains over https, nothing else', () => {
  const start = 'https://example.com/app';
  assert.strictEqual(P.navAllowed('https://example.com/login', start), true);
  assert.strictEqual(P.navAllowed('https://EXAMPLE.com/x', start), true);
  assert.strictEqual(P.navAllowed('https://auth.example.com/x', start), true);
  assert.strictEqual(P.navAllowed('https://a.b.example.com/x', start), true);
  assert.strictEqual(P.navAllowed('https://notexample.com/', start), false);
  assert.strictEqual(P.navAllowed('https://example.com.evil.net/', start), false);
  assert.strictEqual(P.navAllowed('http://example.com/', start), false);
  assert.strictEqual(P.navAllowed('https://example.com:8443/', start), false);
  assert.strictEqual(P.navAllowed('https://u:p@example.com/', start), false);
  assert.strictEqual(P.navAllowed('file:///C:/Windows/win.ini', start), false);
  assert.strictEqual(P.navAllowed('garbage', start), false);
  // a subdomain start does not open up its parent
  assert.strictEqual(P.navAllowed('https://example.com/', 'https://app.example.com/'), false);
  // file panel (smoke): only inside its folder
  assert.strictEqual(P.navAllowed(pathToFileURL(path.join(dir, 'b.html')).href, inDir, { dir }), true);
  assert.strictEqual(P.navAllowed('file:///C:/Windows/win.ini', inDir, { dir }), false);
  assert.strictEqual(P.navAllowed('https://example.com/', inDir, { dir }), false);
});

test('externalOk: only http(s) links leave for the browser', () => {
  assert.strictEqual(P.externalOk('https://example.com/'), true);
  assert.strictEqual(P.externalOk('http://example.com/'), true);
  assert.strictEqual(P.externalOk('file:///C:/Windows/system32/calc.exe'), false);
  assert.strictEqual(P.externalOk('ms-settings:privacy'), false);
  assert.strictEqual(P.externalOk('javascript:alert(1)'), false);
  assert.strictEqual(P.externalOk(''), false);
});

test('titleBadge: the number in "(n) ..." at the start of the title', () => {
  assert.strictEqual(P.titleBadge('(2) Demo'), 2);
  assert.strictEqual(P.titleBadge('(12) Inbox | Chat'), 12);
  assert.strictEqual(P.titleBadge('Demo (2)'), 0);
  assert.strictEqual(P.titleBadge('Demo'), 0);
  assert.strictEqual(P.titleBadge(''), 0);
  assert.strictEqual(P.titleBadge(undefined), 0);
  assert.strictEqual(P.titleBadge('(123456) x'), 9999);
});
