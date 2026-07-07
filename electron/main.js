// Thin Electron wrapper: start the existing web server in this (main) process on
// a free local port, then load it in a native window. Zero changes to the app.
import { app, BrowserWindow, Menu } from 'electron';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ICON = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'icon.png');

// Note: the sandbox is disabled via the `--no-sandbox` flag in the `start`
// script (see package.json). Chromium reads that from argv very early, so it
// can't be set reliably here. It's needed because the SUID sandbox requires a
// root-owned chrome-sandbox, and this is an unprivileged local tool.

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

function waitForServer(url, tries = 100) {
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get(url, (res) => { res.resume(); resolve(); });
      req.on('error', () => (--tries <= 0 ? reject(new Error('server did not start')) : setTimeout(attempt, 100)));
    };
    attempt();
  });
}

let win;

async function start() {
  // Packaged, the app dir is read-only, so keep writable state (encrypted
  // secrets, server config, plugin data) in the per-user data directory.
  if (app.isPackaged) {
    const dataDir = app.getPath('userData');
    fs.mkdirSync(dataDir, { recursive: true });
    process.env.TSM_DATA_DIR = dataDir;
  }
  const port = process.env.PORT ? Number(process.env.PORT) : await freePort();
  process.env.PORT = String(port);
  const server = await import('../server/index.js'); // begins listening on PORT in this process
  // Tear down this instance's SSH masters when the app quits, so ControlPersist
  // masters don't leak as orphaned ssh processes across restarts / reinstalls.
  app.on('before-quit', () => { try { server.shutdownMasters?.(); } catch { /* ignore */ } });
  const base = `http://127.0.0.1:${port}`;
  await waitForServer(`${base}/api/servers`);

  Menu.setApplicationMenu(null);
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    title: 'tsmanager',
    icon: ICON,
    backgroundColor: '#1e1e1e',
    autoHideMenuBar: true,
  });
  await win.loadURL(base);
}

app.whenReady().then(start).catch((e) => {
  console.error(e);
  app.quit();
});

app.on('window-all-closed', () => app.quit());
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) start(); });
