// Detailed Discord notifications (who wrote, what) through Discord's official local RPC: the Discord
// desktop app, when running, exposes a named pipe (\\.\pipe\discord-ipc-N). It needs a Discord application
// of the user's own (developer portal): its client id and secret are stored here, the secret and the
// refresh token encrypted with Windows' DPAPI (safeStorage) in userData/discord-rpc.json.
// Flow: HANDSHAKE -> AUTHORIZE (Discord shows an "authorize" prompt once) -> code -> token (discord.com)
// -> AUTHENTICATE -> SUBSCRIBE NOTIFICATION_CREATE. Reconnects on its own when Discord restarts.
const net = require('net');
const fs = require('fs');
const path = require('path');
const { app, safeStorage } = require('electron');
const { t } = require('../renderer/i18n.js');

const SCOPES = ['rpc', 'rpc.notifications.read'];
const REDIRECT = 'http://localhost';
const file = () => path.join(app.getPath('userData'), 'discord-rpc.json');

let cfg = null; // { clientId, secret, refresh, token, expires, user }
let sock = null;
let state = 'off'; // off | waiting (no Discord app) | authorizing | on | error
let lastError = '';
let onNotify = () => {};
let onState = () => {};
let retry = null;
const pending = new Map();

const enc = (s) => (s ? safeStorage.encryptString(s).toString('base64') : '');
const dec = (s) => { try { return s ? safeStorage.decryptString(Buffer.from(s, 'base64')) : ''; } catch { return ''; } };
function load() {
  if (cfg) return cfg;
  try { const j = JSON.parse(fs.readFileSync(file(), 'utf8')); cfg = { ...j, secret: dec(j.secret), refresh: dec(j.refresh) }; } catch { cfg = null; }
  return cfg;
}
function persist() {
  if (!cfg) { try { fs.unlinkSync(file()); } catch { /* none */ } return; }
  fs.writeFileSync(file(), JSON.stringify({ clientId: cfg.clientId, secret: enc(cfg.secret), refresh: enc(cfg.refresh), user: cfg.user }));
}
function status() { return { configured: !!load()?.clientId, state, error: lastError, user: cfg?.user || '' }; }
function setState(s, err = '') {
  state = s; lastError = err;
  if (err) console.error(`[discord-rpc] ${err}`); else console.log(`[discord-rpc] ${s}`);
  onState(status());
}

// Frames: opcode (int32 LE), length (int32 LE), JSON.
function send(op, data) {
  const json = Buffer.from(JSON.stringify(data));
  const head = Buffer.alloc(8); head.writeInt32LE(op, 0); head.writeInt32LE(json.length, 4);
  sock?.write(Buffer.concat([head, json]));
}
let nonce = 0;
function command(cmd, args, evt) {
  const n = String(++nonce);
  send(1, { cmd, args, evt, nonce: n });
  return new Promise((resolve, reject) => {
    pending.set(n, { resolve, reject });
    setTimeout(() => { if (pending.delete(n)) reject(new Error(`${cmd}: nessuna risposta`)); }, cmd === 'AUTHORIZE' ? 120000 : 15000);
  });
}
function onMessage(op, msg) {
  if (op === 3) return send(4, msg); // ping
  if (op === 2) { // Discord closed the connection: a wrong client id won't fix itself, so no retry
    const bad = msg.code === 4000;
    const s = sock; sock = null; s?.destroy(); clearTimeout(retry);
    setState('error', bad ? t('Client ID non valido') : msg.message || t('connessione chiusa'));
    if (!bad) retry = setTimeout(connect, 30000);
    return;
  }
  if (msg.cmd === 'DISPATCH') {
    if (msg.evt === 'READY') authenticate().catch((e) => setState('error', e.message));
    else if (msg.evt === 'NOTIFICATION_CREATE') onNotify(msg.data);
    return;
  }
  const p = pending.get(msg.nonce);
  if (!p) return;
  pending.delete(msg.nonce);
  if (msg.evt === 'ERROR') p.reject(new Error(msg.data?.message || 'errore RPC')); else p.resolve(msg.data);
}

async function token(params) {
  const body = new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.secret, redirect_uri: REDIRECT, ...params });
  const res = await fetch('https://discord.com/api/oauth2/token', { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`token: ${j.error_description || j.error || res.status}`);
  cfg.token = j.access_token; cfg.refresh = j.refresh_token; cfg.expires = Date.now() + (j.expires_in - 60) * 1000;
  persist();
}

async function authenticate() {
  if (!cfg.token || Date.now() > (cfg.expires || 0)) {
    if (cfg.refresh) await token({ grant_type: 'refresh_token', refresh_token: cfg.refresh }).catch(() => { cfg.refresh = ''; });
    if (!cfg.refresh) { // first time (or the refresh token expired): Discord asks the user once
      setState('authorizing');
      const { code } = await command('AUTHORIZE', { client_id: cfg.clientId, scopes: SCOPES });
      await token({ grant_type: 'authorization_code', code });
    }
  }
  const auth = await command('AUTHENTICATE', { access_token: cfg.token });
  cfg.user = auth.user?.global_name || auth.user?.username || cfg.user; persist();
  await command('SUBSCRIBE', {}, 'NOTIFICATION_CREATE');
  setState('on');
}

function connect(i = 0) {
  clearTimeout(retry);
  if (!load()?.clientId || sock) return;
  const s = net.createConnection(`\\\\?\\pipe\\discord-ipc-${i}`);
  let buf = Buffer.alloc(0);
  s.on('connect', () => { sock = s; send(0, { v: 1, client_id: cfg.clientId }); });
  s.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 8) {
      const op = buf.readInt32LE(0), len = buf.readInt32LE(4);
      if (buf.length < 8 + len) break;
      let msg = {}; try { msg = JSON.parse(buf.toString('utf8', 8, 8 + len)); } catch { /* skip */ }
      buf = buf.subarray(8 + len);
      onMessage(op, msg);
    }
  });
  s.on('error', () => {
    if (sock !== s && i < 9) return connect(i + 1); // try the next pipe
    if (sock !== s) { if (state !== 'waiting') setState('waiting'); retry = setTimeout(connect, 30000); }
  });
  s.on('close', () => {
    if (sock !== s) return;
    sock = null;
    for (const p of pending.values()) p.reject(new Error(t('connessione chiusa')));
    pending.clear();
    if (cfg) { if (state === 'on') setState('waiting'); retry = setTimeout(connect, 15000); }
  });
}

module.exports = {
  init(h) { onNotify = h.onNotify || onNotify; onState = h.onState || onState; if (load()?.clientId) connect(); },
  configured: () => !!load()?.clientId,
  status,
  // New client id/secret: (re)connects and asks Discord for authorization.
  setup({ clientId, clientSecret }) {
    clientId = String(clientId || '').trim(); clientSecret = String(clientSecret || '').trim();
    if (!/^\d{15,22}$/.test(clientId)) throw new Error(t('Il Client ID è un numero di 17–20 cifre.'));
    if (clientSecret.length < 20) throw new Error(t('Il Client Secret sembra incompleto.'));
    sock?.destroy(); sock = null;
    cfg = { clientId, secret: clientSecret, refresh: '' };
    persist();
    connect();
  },
  reset() { clearTimeout(retry); cfg = null; persist(); const s = sock; sock = null; s?.destroy(); setState('off'); },
};
