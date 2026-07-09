# tsmanager

One simple web UI to tame many SSH servers, their tmux sessions, and the web
apps running on them — so you stop drowning in terminals and port-forwards.

Click a server → open its **Console**, attach any **tmux** session, or launch a
**Browser** that sees the network exactly as that server does (including the
server's own `127.0.0.1:PORT` dev apps). Extend it with **plugins** (Notes, and
your own).

Open the server manager's **Files** tab to browse files as a tree, preview
plain text and browser-viewable images, and download files or folders. Remote
downloads use `rsync` when available and fall back to `scp`.

## Plugins

tsmanager is a plugin host. A plugin is a self-contained folder under `plugins/`
that can add a backend API and a UI panel, toggled on/off at runtime from the
**⚙ Plugins** panel (enabled set persists in `plugins.enabled.json`).

```
plugins/<id>/
  plugin.json    # { id, name, icon, description, backend, frontend }
  backend.js     # export default (ctx) => { ctx.router.get('/x', ...) }
  frontend.js    # export function mount(el, api) {}  / unmount(el) {}
```

Each plugin's backend gets a scoped `ctx`:
- `ctx.router` — Express router mounted at `/api/plugins/<id>/*`
- `ctx.store` — per-plugin JSON key/value store (`data/<id>.json`)
- `ctx.secrets` — encrypted secrets (Electron safeStorage; AES fallback under plain node)
- `ctx.ai` — shared OpenAI-compatible client: `await ctx.ai.complete({ prompt })`

The frontend gets `api.call(path, opts)` which hits its own backend namespace.
Enabling a plugin loads its router live and mounts its UI; disabling drops the
router (its API 404s) and unmounts the UI — no restart. Drop in a new folder,
open ⚙, toggle it on.

Bundled: **Notes** (`plugins/notes/`) — a minimal reference plugin.

The AI client reads `ai:baseUrl` / `ai:apiKey` / `ai:model` from the secret
store. Set them once; values are encrypted at rest.

## How it works

- The backend drives the **system `ssh` binary** via `node-pty`. That means your
  `~/.ssh/config`, keys, `ssh-agent`, `ProxyJump`, and password prompts all work
  as-is. Optional stored SSH passwords are kept in the encrypted secret store.
- All ssh calls for a server share **one connection** via SSH `ControlMaster`
  multiplexing. The Console authenticates once (type your password there if
  needed); tmux attaches and the browser proxy reuse it with no re-auth.
- **Console / tmux** = a web terminal (`xterm.js`) over a WebSocket bridged to an
  ssh PTY. tmux uses `new-session -A` so it attaches if the session exists or
  creates it otherwise — yours or a shared one.
- **Browser** = a per-server **SOCKS5 proxy tunneled over SSH** (like `ssh -D`),
  then a dedicated Chrome profile pointed at it. Because SSH opens the outbound
  connection *from the server*, the browser sees every site, port, `127.0.0.1`
  app, HTTPS and websocket exactly as the server would.

Frontend is plain HTML + JS with no build step; `xterm.js` is served straight
from `node_modules`.

## Setup

```bash
npm install          # installs deps + Electron, and rebuilds node-pty for Electron
npm start            # launches the desktop (Electron) app
```

If `node-pty` isn't rebuilt for Electron automatically, run `npm run rebuild` once.

### Desktop app vs. browser

`npm start` runs tsmanager as an **Electron desktop app** — it starts the server
in-process on a random local port and opens it in a window.

You can still run it as a plain web server (open in your own browser) with:

```bash
npm run serve        # http://127.0.0.1:7070  (set PORT to change)
```

Note: `node-pty` is a native module compiled for **one** runtime at a time.
`npm install`/`npm run rebuild` build it for **Electron**, so `npm run serve`
(plain Node) needs `npx electron-rebuild -w node-pty --version <node-abi>` or a
`npm rebuild node-pty` first. Pick the runtime you actually use.

### Server configuration (encrypted)

Servers are configured in the app, not by hand: click **+** next to the
**SERVERS** header to add/edit/delete servers (id, name, host, port, user,
optional password, extra `sshOptions`).

Because a server can carry an SSH password, the whole server config is kept in
the **encrypted secret store**, not a plaintext file. Inside the Electron
desktop app it's encrypted at rest with the OS keychain via `safeStorage`;
under plain `node` (`npm run serve`) `safeStorage` is unavailable, so it falls
back to AES-256-GCM with a local key file next to the git-ignored
`secrets.json`.

- On first run, an existing plaintext `servers.json` (or `servers.sample.json`)
  is **migrated** into the store; if encryption is available the plaintext
  `servers.json` is then deleted so no password is left readable on disk.
- `id` — unique, stable (also picks the server's SOCKS port = `socksBasePort + index`).
- `sshOptions` — space-separated extra `ssh` flags (ProxyJump, IdentityFile, etc.).
- The password is never sent back to the UI (only whether one is stored); leave
  the password field blank when editing to keep the current one.
- Config encrypted under the desktop app can't be read under plain `node`; the
  server boots with no servers and refuses to overwrite it — use `npm start`.

## Notes

- Binds to `127.0.0.1` only and rejects non-loopback browser origins.
- For a password-auth server, open the **Console** first so ControlMaster
  authenticates; then Browser/tmux reuse that connection without prompting.
- The Browser feature launches a real Chrome with an isolated profile per server
  (`$TMPDIR/tsm-browser-<id>`), so its cookies/sessions stay separate.
