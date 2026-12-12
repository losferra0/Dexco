const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

test('integration.html: CSP hash matches the inline loader, no eval allowed', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'integration.html'), 'utf8').replace(/\r\n?/g, '\n'); // HTML parsers normalize newlines
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)[1];
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  const hash = crypto.createHash('sha256').update(script).digest('base64');
  assert.ok(csp.includes(`'sha256-${hash}'`), 'update the sha256 in the CSP');
  assert.ok(!/unsafe-eval/.test(csp));
  assert.ok(/object-src 'none'/.test(csp));
  const prefetch = html.indexOf('<meta http-equiv="x-dns-prefetch-control" content="off">');
  assert.ok(prefetch > 0 && prefetch < html.indexOf('<script'), 'DNS prefetch off before any script');
});
