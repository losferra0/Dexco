# Themes and integrations

Dexco can be extended by the community with two kinds of packages. Both are plain folders you copy into Dexco's data
folder, `%APPDATA%\gamelauncher` (Settings › Community has buttons that open the right folders):

```
%APPDATA%\gamelauncher\
  themes\<id>\theme.json            a theme (CSS, optional font)
  integrations\<id>\integration.json   an integration (a script that runs in a sandbox)
  integrations-data\<id>\            private data of an integration (its storage and image cache)
```

Rules shared by both:

- `id` matches `^[a-z0-9][a-z0-9-]{1,39}$` and **must be the folder name**.
- `dexco` (optional) is `">=X.Y.Z"` and means "needs at least this version of Dexco". Nothing else is accepted.
- A folder without its manifest, with broken JSON or a bad field is listed in Settings › Community as invalid, with the reason. It is never skipped silently and never crashes Dexco.
- There is no store, signing or review: a package is exactly the files in its folder, so only install what you trust.

Examples to copy: [`examples/themes/neon-night`](../examples/themes/neon-night) and [`examples/integrations/hello-notify`](../examples/integrations/hello-notify).

---

## Publishing to the Workshop

The Workshop is the public catalog of themes and integrations at https://dexco.bghoevr.it/workshop. Installing from the Workshop comes with a later version of Dexco; until then, a theme or an integration is installed by copying a folder you got from its author, as described above.

**Who can publish.** Anyone with a GitHub account: sign in on the site, then use Publish. The first person to upload an `id` owns it, even while that upload is pending or after it is rejected. The ids `dexco`, `default`, `admin` and `workshop` are reserved.

**What a package is.** A folder named after its `id`, with exactly one manifest at its root (`theme.json` makes a theme, `integration.json` makes an integration), a preview image and a short plain-text description. A theme has no `.js` file. An integration has exactly one `.js` file, the one named by `main`. Versions are `X.Y.Z`.

**Limits.**

| What | Limit |
|---|---|
| File types (lower case) | `.json .css .js .png .jpg .jpeg .webp .svg .woff2 .ttf` |
| One file | 512 KB |
| Whole package, preview included | 2 MB |
| Files | 40 |
| Path depth | 4, characters `A-Z a-z 0-9 . _ / -` only, no `..` |
| Description | 500 characters |
| Preview | png, jpg or webp, 512 KB |
| Uploads | 10 per author per 24 hours |

An `.svg` that contains `<script`, an `on...=` attribute, `javascript:` or `<foreignObject` is refused.

**Automatic checks.** The text files of a package (`.js .css .svg .json`) and its fonts are sent to [VirusTotal](https://www.virustotal.com); the result is shown to the reviewer. The site also runs a static analysis in the reviewer's browser (for example which hosts and permissions a script uses). These checks only help the reviewer: they approve nothing.

**Review.** Nothing goes public before the maintainer has reviewed and approved it by hand. The files of a rejected version are deleted.

**Updates.** Upload a new version (it must be greater than the last approved one). It becomes pending; the approved version stays live until the new one is approved. There is one pending version per package, and a new upload replaces it.

**Revocation and bans.** The maintainer can revoke a package that turns out to be harmful or broken: it disappears from the catalog, and the reason is kept. An author who breaks the rules can be banned, which blocks new uploads and rejects their pending versions, and can also revoke their packages.

**Privacy.** The site stores your GitHub id, login and avatar URL, and your packages. It sets only a session cookie and a short-lived sign-in cookie, and it has no analytics. Files you upload are sent to VirusTotal and can be seen by its community.

---

## Themes

A theme restyles the launcher, the overlay and the notifications. Pick it in Settings › Appearance › Theme › "Della community" (community), then choose the theme. Changes to the theme folder are picked up while Dexco is running.

### `theme.json`

| Field | Required | Meaning |
|---|---|---|
| `id`, `name`, `version` | yes | Strings. `id` = folder name. |
| `author` | no | Shown in Settings. |
| `dexco` | no | `">=0.2.0"`, minimum Dexco version. |
| `colors.mode` | no | `"fixed"`: the theme sets its own `accent` and `bg`, and they no longer follow the selected game. Anything else (or missing): `"game"`, Dexco keeps the colors of the selected game. |
| `colors.accent`, `colors.bg` | with `fixed` | Set both. If one is missing or not a valid color, the launcher still stops following the game: the valid one applies and the other stays at Dexco's default, while notifications and overlay cards (which need both) use the game's colors. |
| `colors.fg` | no | Text color, applied in either mode. |
| `css` | no | Stylesheet, a path relative to the theme folder (max 512 KB). |
| `font` | no | Font file, a path relative to the theme folder. Becomes `--font`. |

Colors accept `#rgb`, `#rrggbb` (and 4/8-digit hex), a color name, or `rgb()/rgba()/hsl()/hsla()`. Anything else is ignored.

```json
{
  "id": "neon-night", "name": "Neon Night", "author": "Dexco", "version": "1.0.0",
  "dexco": ">=0.2.0",
  "colors": { "mode": "fixed", "accent": "#ff2bd6", "bg": "#0b0614", "fg": "#f5f0ff" },
  "css": "theme.css"
}
```

### Stable CSS variables

These are the variables Dexco commits to keeping: `--accent`, `--bg`, `--fg`, `--dim`, `--card-w`, `--gap`, `--pad`, `--banner-h`, `--font`. Class names and the page structure can change between versions, so prefer overriding variables and keep selectors few.

The same stylesheet is loaded in three pages: the launcher, the in-game overlay and the notifications. The overlay and the notifications are transparent windows drawn over your game, so a rule such as `body { background: ... }` would cover the game. To style one page only, start the selector with `html[data-page="launcher"]`, `html[data-page="overlay"]` or `html[data-page="notify"]` (stable too):

```css
html[data-page="launcher"] body { background-image: url(img/embers.svg); background-size: cover; }
```

### What the CSS may do (sanitizer)

Your CSS is cleaned before it is applied, so a theme cannot call out to the network:

- Any declaration or rule that contains a **backslash** is dropped (CSS escapes can hide `url(` or `https:`). Do not use escapes such as `\68ttp` or `content: "\201C"`.
- `@import` is removed.
- `url()` accepts only **relative paths inside the theme folder** (`url(img/bg.png)`), or `#fragment` references. Remote URLs, `//host/x`, `data:`, drive letters, rooted paths and `..` become `none`, and so does a path with spaces, quotes or parentheses in it, or a `url()` with anything after the path. Relative paths are resolved to files inside the theme folder.
- `image-set()`, `cross-fade()` and `src()` accept only `url()` arguments, resolutions (`1x`, `2dppx`, `192dpi`), `type("image/avif")` in `image-set()` and percentages in `cross-fade()`; anything else inside (a bare string, `var()`, another function) drops the whole function. `image()`, `element()` and `paint()` always become `none`.
- Comments are removed. Over 512 KB the stylesheet is ignored (the colors still apply).

---

## Integrations

An integration is a JavaScript file that runs hidden inside Dexco and talks to it through a small API (the global `dexco`). It can add games to the library, show notifications, read some files, add a web panel and more, but only what you declare and the user approves.

A new integration starts **disabled**. Enable it in Settings › Community: Dexco shows the permissions it asks for, in plain words, and only then starts it.

### The sandbox

- The script runs in a **dedicated Web Worker** started by a hidden page: **no Node.js, no `require`, no DOM** (`document`, `window`, elements, `localStorage` do not exist). `eval`, `new Function` and nested workers are not available.
- What you have is what a worker has: `fetch`, `WebSocket`, `setTimeout`/`setInterval`, `Promise`, `JSON`, `URL`, `TextEncoder`/`TextDecoder`, `crypto.getRandomValues`, `console.*`, and the global `dexco`.
- **One file:** `main` must hold all the code. Files next to it cannot be loaded (`importScripts('other.js')` fails), so if you write several modules, bundle them into one classic script (for example with esbuild, `--bundle --format=iife`). `importScripts()` and `import()` work only for `https` scripts on a declared host. A `'use strict'` at the top of the file still applies.
- Network: only `https` and `wss` to the hosts in `permissions.network` (and their subdomains, any port). Everything else, including `http`, `localhost`, WebTransport and other hosts, is refused before any connection or DNS lookup is made.
- No camera, microphone, geolocation or downloads; no popups; no navigation away.
- The only way out is `dexco`, and each call is checked against the approved permissions. Arguments must be plain data (they are copied); passing a function rejects the call.
- Dexco's own data folders (`%APPDATA%\gamelauncher` and the community folder with the other integrations' data) can **never** be read through `files.*`, even if a `files` entry would include them.

### `integration.json`

| Field | Required | Meaning |
|---|---|---|
| `id`, `name`, `version`, `main` | yes | `main` is the script, a path inside the folder. |
| `author`, `dexco` | no | As for themes. |
| `permissions` | no | See below. Without it the integration can only log, use its private storage and receive game events (`dexco.on('game')`). |

### Permissions

```json
"permissions": {
  "notify": true,
  "games": true,
  "panel": { "url": "https://example.com/inbox", "title": "Inbox" },
  "network": ["example.com"],
  "files": ["%LOCALAPPDATA%\\SomeGame"],
  "registry": ["HKCU\\Software\\SomeGame"],
  "launch": ["steam", "exe"]
}
```

| Permission | What it allows | Consent screen says |
|---|---|---|
| `notify` | `dexco.notify()` | Show notifications |
| `games` | `dexco.games.set()` | Add games to the library |
| `panel` | A web panel of the declared site in the launcher and overlay, plus `dexco.panel.badge()` | Open the *title* panel (*host*) |
| `network` | List of domains. `https`/`wss` to those hosts and subdomains; remote game images from them | Connect to *host*, one line per domain |
| `files` | List of folders (`%VAR%` allowed). Read files and list folders inside them (real paths are checked, so `..`, junctions/symlinks and UNC paths do not escape). Also the places local game images and executables may live | Read files in *path*, one line per folder |
| `registry` | List of key prefixes. Read values at or below them | Read the registry under *key*, one line per key |
| `launch` | Executables and links that games may start, see below | Run programs in *path* (one line per `files` folder) / Open *scheme*: links |

The consent screen always adds "Know which game you start": every integration receives the game events.

Details:

- **Paths** can use `%VAR%`. An undefined variable, a UNC path (`\\server\share`), a device path (`\\?\`), an alternate data stream or control characters are refused. Comparison ignores case.
- **Registry keys** must start with a short hive: `HKLM`, `HKCU`, `HKCR`, `HKU`, `HKCC`. Long names (`HKEY_LOCAL_MACHINE\...`) are refused, in `permissions.registry` as well as in calls.
- **`panel`**: `https` only, no `user:password@`. The panel page stays on its host and subdomains (same port). Links to other sites go to your browser, but only while the panel is on screen and at most one every 3 seconds; anything that is not http(s) is dropped. The panel has its own cookie jar and every browser permission denied. An unread count in the page title like `(3) Inbox` becomes the badge unless the script sets one with `panel.badge`.
- **`launch`** has two uses:
  - `"exe"` lets games start executables. It is **not enough alone**: the `.exe` (and `cwd`) must also sit inside a folder listed in `files`. The consent screen then shows "Run programs in *path*" for each `files` folder.
  - Any other entry is a URI scheme (`steam`, `com.epicgames.launcher`, ...) that games may open, written without the colon. `http`, `https`, `file`, `javascript`, `data` and `vbscript` are **never** allowed, even if listed.
- If an update of the integration asks for **anything new** (a new domain, folder, scheme, a changed panel URL...), it is switched off, shown as "needs approval" in Settings › Community, and starts again only after the user approves the new list. Asking for less changes nothing.

### The API (`dexco`)

Every method returns a Promise and rejects with an `Error` if the permission is missing or the input is refused.

| Call | Needs | Does |
|---|---|---|
| `dexco.notify({ title, text?, where?, icon? })` | `notify` | Shows a notification over the game. `title` is required (max 120 chars), `text` max 300, `where` max 60. The card shows `where · <integration name>`, or only the integration name without `where`, so it cannot pass for Dexco. `icon` is a local file or an https image from a declared host. Resolves `true`, or `false` if dropped by the rate limit. |
| `dexco.games.set(list)` | `games` | Replaces **all** the games this integration provides. Resolves with the number accepted, or `null` if a newer call replaced it. |
| `dexco.files.read(path, encoding?)` | `files` | Reads a file. `encoding`: `'utf8'` (default) or `'base64'`. Max 20 MB. |
| `dexco.files.list(dir)` | `files` | `[{ name, dir }]`, max 5000 entries. |
| `dexco.registry.read(key, value?)` | `registry` | With `value` a string: that value's data, or `null`. With `''`: the key's default value. Without `value`: an object `{ name: data }` of the key's values (not subkeys). Data comes back as the text `reg` prints. |
| `dexco.panel.badge(n)` | `panel` | Sets the number on the panel button (0 to 9999). |
| `dexco.storage.get(key)` / `dexco.storage.set(key, value)` | none | Private JSON storage, 1 MB in total, key max 200 chars. `get` gives `null` if missing; setting `null` deletes. Kept in `integrations-data\<id>.json`. |
| `dexco.on('game', cb)` | none | `cb({ id, title, state })` whenever any game starts (`'start'`) or stops (`'stop'`). `id` is the game's Dexco id. Up to 50 listeners. |

### Games

```js
dexco.games.set([{
  id: 'demo',                                   // becomes "<integration-id>:demo" in Dexco
  title: 'Hello Dexco',                         // max 300 chars
  installed: true,                              // optional, default true
  launch: { type: 'uri', target: 'steam://open/games' },
  images: { cover: 'C:\\Games\\demo\\cover.png', hero: 'https://cdn.example.com/hero.jpg' }, // optional: cover, hero, logo, icon
  stats: { playtimeMinutes: 120, lastPlayed: '2026-12-01T20:00:00Z', achievements: { unlocked: 3, total: 10 } }, // optional
}]);
```

- `launch` is either `{ type: 'uri', target: 'scheme:...' }` (the scheme must be in `permissions.launch`) or `{ type: 'exe', target: 'C:\\...\\game.exe', args?: string[], cwd?: string }` (needs `files` **and** `"exe"` in `launch`; target and `cwd` must be inside a `files` folder, and Dexco's own data folders are refused). Games with an invalid `launch` are dropped; the log says how many.
- Game ids are namespaced as `<integration-id>:<id>`; the same id twice keeps the first. A built-in library game with the same id wins over an integration's.
- Images are a local file inside a `files` folder, or an `https` URL on a `network` host. Remote images are **downloaded and cached by Dexco** (png, jpg, webp, gif, avif; max 5 MB each, 256 MB per integration, in `integrations-data\<id>\art`), so the interface never contacts a host itself. Anything else is ignored.
- **Integration games get no Steam artwork lookup**: only what the integration gives is shown.
- The list can be at most 5000 entries per call (2000 are kept) and Dexco applies it at most once a second, the latest list winning.
- When the integration fails or is disabled, its games disappear.

### Limits

| What | Limit |
|---|---|
| `notify` | 1 per 5 s per integration; the others are dropped (resolve `false`), not queued |
| All calls | 20 per second, bursts of 40; 8 in flight at once |
| One call's arguments | max 3 arguments, 2 MB of data |
| `games.set` | 5000 entries per call, applied once a second |
| `files.read` | 20 MB |
| `storage` | 1 MB per integration |
| Log | the first 200 console lines of each run are kept |

### Failure states

- If the script throws an uncaught error (or leaves a rejected promise unhandled) in its first 5 seconds, stops answering for 10 seconds (infinite loop), or its page crashes, the integration is marked **error** with the reason, its games and panel disappear, and Dexco keeps working. It is **not restarted automatically**: fix it, then disable and enable it again in Settings › Community.
- Integrations with new permissions after an update show **needs approval** and do not run.
- An id already used by a built-in source (`steam`, `epic`, ...) is refused as "reserved".

### Minimal example

```json
{
  "id": "hello-notify", "name": "Hello Notify", "author": "Dexco", "version": "1.0.0",
  "dexco": ">=0.2.0", "main": "main.js",
  "permissions": { "notify": true, "games": true, "launch": ["steam"] }
}
```

```js
dexco.games.set([{ id: 'demo', title: 'Hello Dexco', launch: { type: 'uri', target: 'steam://open/games' } }]);
dexco.on('game', (g) => {
  if (g.state === 'start') dexco.notify({ title: `Have fun with ${g.title}!` });
});
```

---

## Local notification endpoint

For tools that are not integrations (scripts, other programs) Dexco can listen for notifications on your own PC.

- **Off by default.** Turn it on in Settings › Community. It listens on `127.0.0.1:47801` only, never on the network.
- Every request needs `Authorization: Bearer <token>`. The token is made when you first enable it and is shown in Settings › Community. Treat it like a password.
- Requests that carry an `Origin` header (that is, from a web page in a browser) are refused with 403.
- `POST /notify`, `Content-Type: application/json`, body up to 8 KB: `{ "title": "...", "text": "...", "source": "..." }`. `title` is required (max 120), `text` max 300, `source` max 60 (the card shows `source · Local notification`, or only `Local notification` without `source`, in the interface language).
- Rate limit: 1 per 5 seconds per `source`, and 1 per second overall. Extra requests get `429` and are dropped.
- Answers: `204` shown, `400` bad body, `401` bad token, `403` Origin present, `404` wrong path or method, `413` too big, `429` rate limited.

```bash
curl -X POST http://127.0.0.1:47801/notify \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title":"Build finished","text":"All tests passed","source":"my-script"}'
```

```powershell
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:47801/notify `
  -Headers @{ Authorization = 'Bearer YOUR_TOKEN' } `
  -ContentType 'application/json' `
  -Body '{"title":"Build finished","text":"All tests passed","source":"my-script"}'
```

### Example: a Claude Code hook

This is only an example of what you can build. Dexco does not set it up and nothing here is installed for you: if you want it, **you** add it to your own Claude Code settings (`~/.claude/settings.json`). It tells you over your game when Claude Code needs you or has finished:

```json
{
  "hooks": {
    "Notification": [{ "hooks": [{ "type": "command",
      "command": "curl -s -X POST http://127.0.0.1:47801/notify -H \"Authorization: Bearer YOUR_TOKEN\" -H \"Content-Type: application/json\" -d \"{\\\"title\\\":\\\"Claude Code needs you\\\",\\\"source\\\":\\\"claude-code\\\"}\"" }] }],
    "Stop": [{ "hooks": [{ "type": "command",
      "command": "curl -s -X POST http://127.0.0.1:47801/notify -H \"Authorization: Bearer YOUR_TOKEN\" -H \"Content-Type: application/json\" -d \"{\\\"title\\\":\\\"Claude Code finished\\\",\\\"source\\\":\\\"claude-code\\\"}\"" }] }]
  }
}
```

---

## Debugging

- **Log:** `%APPDATA%\gamelauncher\launcher.log`. Everything an integration prints with `console.log/warn/error` appears with the prefix `[int:<id>]`, along with blocked requests (`richiesta bloccata: <url>`), dropped games and the reason for a failure. Panels log as `[panel:<id>]`. Only the first 200 lines of each run are kept.
- **State:** Settings › Community lists every theme and integration with its state: off, running, error (with the reason), needs approval, or invalid (with the reason).
- After a change to an integration, disable and enable it again to restart it. Theme changes apply live.
- `npm run smoke` (from `app/`) loads the example theme and integrations in a throw-away folder; it never touches your data.
