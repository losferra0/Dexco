const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'integration.html'), 'utf8').replace(/\r\n?/g, '\n'); // HTML parsers normalize newlines
const script = /<script>([\s\S]*?)<\/script>/.exec(html)[1];

test('integration.html: CSP hash matches the inline loader, no eval allowed', () => {
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  const hash = crypto.createHash('sha256').update(script).digest('base64');
  assert.ok(csp.includes(`'sha256-${hash}'`), 'update the sha256 in the CSP');
  assert.ok(!/unsafe-eval|unsafe-inline/.test(html));
  assert.ok(/object-src 'none'/.test(csp) && /default-src 'none'/.test(csp));
  assert.ok(/worker-src blob:/.test(csp) && !/file:/.test(csp));
  const prefetch = html.indexOf('<meta http-equiv="x-dns-prefetch-control" content="off">');
  assert.ok(prefetch > 0 && prefetch < html.indexOf('<script'), 'DNS prefetch off before any script');
});

test('integration.html: the integration runs only in a Worker, never on the page', () => {
  assert.ok(/new Worker\(/.test(script));
  assert.ok(!/createElement\(\s*['"]script/.test(script) && !/\beval\(|new Function\(|importScripts\(/.test(script));
  // the prelude goes on the first line of the worker's code, so it must hold no line comment
  const prelude = /function prelude\(\) \{([\s\S]*?)\n {2}\}\n/.exec(script)[1];
  assert.ok(!/\/\//.test(prelude.replace(/'[^'\n]*'|"[^"\n]*"|`[^`]*`/g, '')), 'no // comments in prelude()');
});
