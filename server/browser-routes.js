import * as pty from 'node-pty';
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function safeProfileName(id) {
  return String(id).replace(/[^A-Za-z0-9_.-]/g, '_');
}

export function registerBrowserRoutes({ app, getServer, getConfig, isPortOpen, ssh }) {
  const proxies = new Map();

  function stopProxy(id) {
    const entry = proxies.get(id);
    if (!entry) return;
    proxies.delete(id);
    try { entry.proc.kill(); } catch { /* already gone */ }
  }

  async function ensureProxy(server) {
    const existing = proxies.get(server.id);
    if (existing && !existing.proc.killed && (await isPortOpen(existing.port))) return existing.port;
    if (existing) stopProxy(server.id);

    const config = getConfig();
    const port = config.socksBasePort + server._index;
    const args = ssh.args(server, { extra: ['-N', '-D', `127.0.0.1:${port}`] });
    const proc = pty.spawn('ssh', args, { name: 'xterm-color', cols: 80, rows: 24, env: process.env });
    ssh.attachPasswordInjection(proc, server);
    let out = '';
    let exited = false;
    proc.onData((d) => { out = (out + d).slice(-4096); });
    proc.onExit(() => { exited = true; proxies.delete(server.id); });
    proxies.set(server.id, { port, proc });

    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      if (exited) {
        throw new Error(`ssh proxy exited. ${out.trim() || 'Try opening the Console first to authenticate.'}`);
      }
      if (await isPortOpen(port)) return port;
      await sleep(200);
    }
    stopProxy(server.id);
    throw new Error('Timed out starting the SOCKS proxy.');
  }

  app.post('/api/servers/:id/browser', async (req, res) => {
    const server = getServer(req.params.id);
    if (!server) return res.status(404).json({ error: 'unknown server' });
    if (server.local) return res.status(400).json({ error: 'this is the local machine — just open a browser normally' });
    try {
      const config = getConfig();
      const port = await ensureProxy(server);
      const url = typeof req.body?.url === 'string' && req.body.url.trim() ? req.body.url.trim() : 'about:blank';
      const profile = path.join(os.tmpdir(), `tsm-browser-${safeProfileName(server.id)}`);
      const browserArgs = [
        `--proxy-server=socks5://127.0.0.1:${port}`,
        '--proxy-bypass-list=<-loopback>',
        `--user-data-dir=${profile}`,
        '--no-first-run',
        '--no-default-browser-check',
        url,
      ];
      const child = spawn(config.browser, browserArgs, { detached: true, stdio: 'ignore' });
      child.on('error', (e) => console.error(`browser launch failed: ${e.message}`));
      child.unref();
      res.json({ socksPort: port, launched: true });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  return {
    shutdown() {
      for (const id of [...proxies.keys()]) stopProxy(id);
    },
  };
}
