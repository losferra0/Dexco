'use strict';
// Opt-in local notification endpoint: POST http://127.0.0.1:<port>/notify with a bearer token.
// Node only. Order of checks: Origin (403), method/path (404), token (401), size/body (413/400),
// rate limit (429, only for valid requests).
const http = require('http');
const crypto = require('crypto');
const { makeLimiter } = require('./guard');

const MAX_BODY = 8 * 1024;
const MAX_TITLE = 120;
const MAX_TEXT = 300;
const MAX_SOURCE = 60;

function tokenOk(header, token) {
  const m = /^Bearer (.+)$/.exec(typeof header === 'string' ? header : '');
  if (!m) return false;
  // Compare digests so the length of the token doesn't leak through timing.
  const a = crypto.createHash('sha256').update(m[1]).digest();
  const b = crypto.createHash('sha256').update(token).digest();
  return crypto.timingSafeEqual(a, b);
}

function parse(raw) {
  let o;
  try { o = JSON.parse(raw); } catch { return null; }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  if (typeof o.title !== 'string' || !o.title.trim()) return null;
  if (o.text != null && typeof o.text !== 'string') return null;
  if (o.source != null && typeof o.source !== 'string') return null;
  return {
    title: o.title.slice(0, MAX_TITLE),
    text: o.text ? o.text.slice(0, MAX_TEXT) : undefined,
    source: o.source ? o.source.slice(0, MAX_SOURCE) : undefined,
  };
}

function start({ port = 47801, token, onNotify, now = Date.now } = {}) {
  if (typeof token !== 'string' || !token) return Promise.reject(new Error('token required'));
  const limitSource = makeLimiter(5000); // per source, so one chatty caller can't drown the others
  const limitAll = makeLimiter(1000); // across all sources: `source` is client-chosen, so it can't be the only limit
  const send = (res, code) => { res.writeHead(code, { Connection: 'close' }); res.end(); };

  const server = http.createServer((req, res) => {
    if (req.headers.origin !== undefined) { req.resume(); return send(res, 403); }
    if (req.method !== 'POST' || (req.url || '').split('?')[0] !== '/notify') { req.resume(); return send(res, 404); }
    if (!tokenOk(req.headers.authorization, token)) { req.resume(); return send(res, 401); }
    if (Number(req.headers['content-length']) > MAX_BODY) { req.resume(); return send(res, 413); }
    if (!/^application\/json\s*(;|$)/i.test(req.headers['content-type'] || '')) { req.resume(); return send(res, 400); }
    const chunks = [];
    let size = 0;
    let done = false;
    req.on('data', (c) => {
      if (done) return;
      size += c.length;
      if (size > MAX_BODY) { done = true; send(res, 413); return; }
      chunks.push(c);
    });
    req.on('error', () => { if (!done) { done = true; send(res, 400); } });
    req.on('end', () => {
      if (done) return;
      done = true;
      const n = parse(Buffer.concat(chunks).toString('utf8'));
      if (!n) return send(res, 400);
      const t = now();
      if (!limitSource(n.source || 'local', t) || !limitAll('all', t)) return send(res, 429);
      try { onNotify?.(n); } catch (e) { console.error('[localApi] onNotify:', e.message); }
      send(res, 204);
    });
  });
  server.headersTimeout = 5000;
  server.requestTimeout = 5000;

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.removeListener('error', reject);
      server.on('error', (e) => console.error('[localApi]', e.message));
      resolve({
        port: server.address().port,
        server,
        stop: () => new Promise((r) => { server.close(() => r()); server.closeAllConnections?.(); }),
      });
    });
  });
}

module.exports = { start };
