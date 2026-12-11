const test = require('node:test');
const assert = require('node:assert');
const { start } = require('../src/main/community/localApi');

const TOKEN = 'secret-token';
async function boot() {
  const got = [];
  const clock = { t: 1000000 };
  const srv = await start({ port: 0, token: TOKEN, onNotify: (n) => got.push(n), now: () => clock.t });
  const url = `http://127.0.0.1:${srv.port}/notify`;
  const post = (body, headers = {}) => fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { srv, got, url, post, clock };
}

test('204 and notification delivered, fields truncated', async () => {
  const { srv, got, post } = await boot();
  try {
    const r = await post({ title: 'T'.repeat(200), text: 'x'.repeat(500), source: 'claude' });
    assert.strictEqual(r.status, 204);
    assert.strictEqual(got.length, 1);
    assert.strictEqual(got[0].title.length, 120);
    assert.strictEqual(got[0].text.length, 300);
    assert.strictEqual(got[0].source, 'claude');
  } finally { await srv.stop(); }
});

test('listens on 127.0.0.1 only', async () => {
  const { srv } = await boot();
  try { assert.strictEqual(srv.server.address().address, '127.0.0.1'); } finally { await srv.stop(); }
});

test('401 with wrong or missing token', async () => {
  const { srv, got, post, url } = await boot();
  try {
    assert.strictEqual((await post({ title: 'a' }, { Authorization: 'Bearer nope' })).status, 401);
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"title":"a"}' });
    assert.strictEqual(r.status, 401);
    assert.strictEqual(got.length, 0);
  } finally { await srv.stop(); }
});

test('400 without title, bad json, or wrong content type', async () => {
  const { srv, post } = await boot();
  try {
    assert.strictEqual((await post({ text: 'x' })).status, 400);
    assert.strictEqual((await post('{nope')).status, 400);
    assert.strictEqual((await post({ title: 'a' }, { 'Content-Type': 'text/plain' })).status, 400);
  } finally { await srv.stop(); }
});

test('429 on a second immediate call from the same source, other sources pass', async () => {
  const { srv, post, clock } = await boot();
  try {
    assert.strictEqual((await post({ title: 'a' })).status, 204);
    assert.strictEqual((await post({ title: 'b' })).status, 429);
    clock.t += 1000;
    assert.strictEqual((await post({ title: 'c', source: 'other' })).status, 204);
    clock.t += 4000; // 5000 after the first call
    assert.strictEqual((await post({ title: 'd' })).status, 204);
  } finally { await srv.stop(); }
});

test('global limit: varying source does not bypass it', async () => {
  const { srv, got, post, clock } = await boot();
  try {
    assert.strictEqual((await post({ title: 'a', source: 's1' })).status, 204);
    clock.t += 500;
    assert.strictEqual((await post({ title: 'b', source: 's2' })).status, 429);
    clock.t += 500;
    assert.strictEqual((await post({ title: 'c', source: 's3' })).status, 204);
    assert.strictEqual(got.length, 2);
  } finally { await srv.stop(); }
});

test('invalid requests do not consume the rate limit', async () => {
  const { srv, post } = await boot();
  try {
    assert.strictEqual((await post({ text: 'x' })).status, 400);
    assert.strictEqual((await post({ title: 'a' })).status, 204);
  } finally { await srv.stop(); }
});

test('403 when an Origin header is present (even before auth)', async () => {
  const { srv, got, post, url } = await boot();
  try {
    assert.strictEqual((await post({ title: 'a' }, { Origin: 'https://x.com' })).status, 403);
    const r = await fetch(url, { method: 'POST', headers: { Origin: 'https://x.com' }, body: '{}' });
    assert.strictEqual(r.status, 403);
    assert.strictEqual(got.length, 0);
  } finally { await srv.stop(); }
});

test('404 for other methods and paths', async () => {
  const { srv, url } = await boot();
  try {
    const base = url.replace('/notify', '');
    assert.strictEqual((await fetch(base + '/')).status, 404);
    assert.strictEqual((await fetch(url)).status, 404);
    assert.strictEqual((await fetch(base + '/other', { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` } })).status, 404);
  } finally { await srv.stop(); }
});

test('413 for a 9 KB body', async () => {
  const { srv, got, post } = await boot();
  try {
    const r = await post({ title: 'a', text: 'x'.repeat(9 * 1024) });
    assert.ok([413, 400].includes(r.status), String(r.status));
    assert.strictEqual(got.length, 0);
  } finally { await srv.stop(); }
});

test('start rejects when the port is in use', async () => {
  const a = await start({ port: 0, token: TOKEN, onNotify() {} });
  try {
    await assert.rejects(start({ port: a.port, token: TOKEN, onNotify() {} }), { code: 'EADDRINUSE' });
  } finally { await a.stop(); }
});

test('start requires a token', async () => {
  await assert.rejects(start({ port: 0, token: '', onNotify() {} }));
});
