// tsmanager — one small server that bridges a web UI to SSH consoles, tmux
// sessions, and per-server SOCKS proxies (for "browse as if from the server").
//
// Design in one breath:
//  - We drive the *system* `ssh` binary via node-pty. That reuses ~/.ssh/config,
//    keys, agent, ProxyJump and password prompts for free.
//  - Every ssh invocation shares one multiplexed connection per server via SSH
//    ControlMaster. The Console authenticates once; tmux attaches and the SOCKS
//    proxy reuse that connection with no re-auth (works even for password auth).

import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSecrets } from './secrets.js';
import { createAI } from './ai.js';
import { createPluginHost } from './plugins.js';
import { registerManagers } from './managers.js';
import { createSSHManager } from './ssh.js';
import { isPortOpen } from './net.js';
import { originGuard } from './security.js';
import { registerServerRoutes } from './server-routes.js';
import { registerBrowserRoutes } from './browser-routes.js';
import { registerFileRoutes } from './file-routes.js';
import { registerTerminalWebSocket } from './terminal-ws.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
// Writable state (secrets, server config, plugin data) lives here. The packaged
// desktop app sets TSM_DATA_DIR to a per-user directory because its install dir
// is read-only (see electron/main.js); under plain `node`/dev it stays in ROOT.
const DATA_DIR = process.env.TSM_DATA_DIR || ROOT;
if (DATA_DIR !== ROOT) fs.mkdirSync(DATA_DIR, { recursive: true });
const PORT = process.env.PORT || 7070;
const CONFIG_PATH = path.join(DATA_DIR, 'servers.json');

// The secret store is the source of truth for server config (it holds SSH
// passwords). Inside Electron it's encrypted with the OS keychain via
// safeStorage; under plain `node` it falls back to AES-256-GCM (see secrets.js).
const secrets = createSecrets(path.join(DATA_DIR, 'secrets.json'));

// ---------------------------------------------------------------- config ----

function normalize(cfg) {
  cfg.servers = cfg.servers || [];
  cfg.browser = cfg.browser || 'google-chrome-stable';
  cfg.socksBasePort = cfg.socksBasePort || 11080;
  // How long the shared SSH connection lingers after its last use. 'yes' keeps
  // it until you Disconnect; a number of seconds auto-expires it.
  cfg.controlPersist = cfg.controlPersist || 'yes';
  // stable index -> deterministic socks port
  cfg.servers.forEach((s, i) => { s._index = i; });
  return cfg;
}

// Split a space-separated ssh option string into argv tokens, honoring quotes
// so values with spaces stay one token — e.g.
//   -o ProxyCommand="cloudflared access ssh --hostname x"
// becomes ['-o', 'ProxyCommand=cloudflared access ssh --hostname x']. The
// quotes are stripped: args are passed to ssh directly (no shell), so a kept
// quote would reach ssh literally and trigger "invalid quotes".
function splitOptions(str) {
  const out = [];
  let cur = '', quote = null, started = false;
  for (const ch of str) {
    if (quote) {
      if (ch === quote) quote = null; else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch; started = true;
    } else if (/\s/.test(ch)) {
      if (started) { out.push(cur); cur = ''; started = false; }
    } else { cur += ch; started = true; }
  }
  if (started) out.push(cur);
  return out;
}

// Inverse of splitOptions for display/editing: re-quote tokens with spaces.
function quoteOption(o) {
  if (!/[\s"']/.test(o)) return o;
  return o.includes('"') ? `'${o}'` : `"${o}"`;
}

// Write the config into the encrypted store (stripping runtime-only fields).
function persist(cfg) {
  normalize(cfg);
  const clean = { ...cfg, servers: cfg.servers.map(({ _index, ...s }) => s) };
  secrets.set('servers', JSON.stringify(clean));
  return cfg;
}

function loadConfig() {
  const stored = secrets.get('servers');
  if (stored) {
    let cfg = null;
    try { cfg = normalize(JSON.parse(stored)); } catch { /* corrupt — re-migrate */ }
    if (cfg) {
      // The store already re-encrypted entries to the strongest scheme at load
      // (see secrets.js); just drop any leftover plaintext servers.json.
      if (fs.existsSync(CONFIG_PATH)) {
        fs.rmSync(CONFIG_PATH);
        console.log('Removed leftover plaintext servers.json (config lives in the encrypted store).');
      }
      return cfg;
    }
  }
  // A `servers` entry exists but couldn't be decrypted here — it was encrypted
  // under an OS keychain we can't reach (e.g. Electron config read under plain
  // node). Do NOT overwrite it (that would destroy the real config); boot empty.
  if (secrets.keys().includes('servers')) {
    console.warn('Server config is encrypted and unreadable here — run the desktop app (npm start). Booting with no servers.');
    return normalize({ servers: [] });
  }
  // First run: migrate the plaintext servers.json (or the sample) into the
  // encrypted store, then delete the plaintext file so no SSH password is left
  // readable on disk (set() always encrypts — OS keychain or AES).
  const src = fs.existsSync(CONFIG_PATH) ? CONFIG_PATH : path.join(ROOT, 'servers.sample.json');
  const cfg = persist(JSON.parse(fs.readFileSync(src, 'utf8')));
  if (fs.existsSync(CONFIG_PATH)) {
    fs.rmSync(CONFIG_PATH);
    console.log('Migrated servers.json into the encrypted store and removed the plaintext file.');
  }
  return cfg;
}

let config = loadConfig();
// The machine running tsmanager, exposed as a pseudo-server so the same
// dashboard/tmux/console works for it — its commands run locally, not over ssh.
const LOCAL_ID = '__local__';
const localServer = { id: LOCAL_ID, name: 'Local machine', host: 'localhost', local: true };
const getServer = (id) => (id === LOCAL_ID ? localServer : config.servers.find((s) => s.id === id));

// True when a stored config exists but can't be decrypted here (an OS-keychain
// blob read under plain node). Writing would overwrite the real config, so block it.
const configLocked = () =>
  secrets.keys().includes('servers') && !secrets.readable('servers');
const storageLabel = () => secrets.osEncryption() ? 'safeStorage (OS keychain)' : 'AES-256-GCM';
const ssh = createSSHManager(() => config.controlPersist);

// SSH helpers (control-socket management, arg building, password injection)
// live in ./ssh.js — no more sshpass dependency.
ssh.reapStaleSockets();

// Tear down this instance's SSH masters on shutdown, so ControlPersist masters
// don't leak as detached ssh processes across dev restarts / reinstalls.
// Synchronous + guarded so it's safe inside signal handlers and can be called
// from Electron's before-quit (see electron/main.js).
let mastersCleaned = false;
let browserRoutes = null;
export function shutdownMasters() {
  if (mastersCleaned) return;
  mastersCleaned = true;
  browserRoutes?.shutdown();
  ssh.shutdownMasters(config?.servers || []);
}
process.on('SIGINT', () => { shutdownMasters(); process.exit(0); });
process.on('SIGTERM', () => { shutdownMasters(); process.exit(0); });

// ------------------------------------------------------------- http api -----

const app = express();
app.use(originGuard);
app.use(express.json());
app.use(express.static(path.join(ROOT, 'web')));
// Serve the two front-end libs straight from node_modules — no build step.
app.use('/vendor/xterm', express.static(path.join(ROOT, 'node_modules/@xterm/xterm')));
app.use('/vendor/addon-fit', express.static(path.join(ROOT, 'node_modules/@xterm/addon-fit')));

registerServerRoutes({
  app,
  getConfig: () => config,
  setConfig: (next) => { config = next; },
  getServer,
  persist,
  configLocked,
  storageLabel,
  splitOptions,
  quoteOption,
  ssh,
});

browserRoutes = registerBrowserRoutes({ app, getServer, getConfig: () => config, isPortOpen, ssh });

// Docker / ports / processes / screen / file managers (all under /api/servers/:id/*).
registerManagers({ app, getServer, isPortOpen, ssh });
registerFileRoutes({ app, getServer, ssh });

// -------------------------------------------------------------- plugins ------

const ai = createAI(secrets);
const pluginHost = createPluginHost({
  pluginsDir: path.join(ROOT, 'plugins'),
  dataDir: path.join(DATA_DIR, 'data'),
  enabledFile: path.join(DATA_DIR, 'plugins.enabled.json'),
  secrets,
  ai,
});

// plugin frontend assets (frontend.js etc.)
app.use('/plugins', express.static(path.join(ROOT, 'plugins')));

// management API — list, then enable/disable (these MUST be registered before
// the catch-all dispatcher below, or it would swallow them).
app.get('/api/plugins', (_req, res) => res.json(pluginHost.list()));
app.post('/api/plugins/:id/enable', async (req, res) => {
  try { await pluginHost.enable(req.params.id); res.json({ ok: true }); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
app.post('/api/plugins/:id/disable', (req, res) => {
  try { pluginHost.disable(req.params.id); res.json({ ok: true }); }
  catch (e) { res.status(400).json({ error: e.message }); }
});
// each enabled plugin's own API lives under /api/plugins/<id>/*
app.use('/api/plugins/:pid', (req, res, next) => pluginHost.dispatch(req, res, next));

// --------------------------------------------------------- websocket ptys ----

const server = http.createServer(app);
registerTerminalWebSocket({ server, getServer, localServer, ssh });

await pluginHost.discover();

server.listen(PORT, '127.0.0.1', () => {
  console.log(`tsmanager running at http://127.0.0.1:${PORT}`);
  console.log(`Servers config: ${CONFIG_PATH}`);
});
