import { execFile } from 'node:child_process';
import { SAFE_NAME } from './shell.js';

export function registerServerRoutes({
  app,
  getConfig,
  setConfig,
  getServer,
  persist,
  configLocked,
  storageLabel,
  splitOptions,
  quoteOption,
  ssh,
}) {
  app.get('/api/servers', (_req, res) => {
    const config = getConfig();
    res.json(config.servers.map((s) => ({ id: s.id, name: s.name || s.host, host: s.host, user: s.user })));
  });

  app.get('/api/servers/config', (_req, res) => {
    const config = getConfig();
    res.json({
      encrypted: true,
      storage: storageLabel(),
      servers: config.servers.map((s) => ({
        id: s.id,
        name: s.name || '',
        host: s.host,
        port: s.port || '',
        user: s.user || '',
        sshOptions: (s.sshOptions || []).map(quoteOption).join(' '),
        hasPassword: !!s.password,
      })),
    });
  });

  app.post('/api/servers', (req, res) => {
    const b = req.body || {};
    const id = String(b.id || '').trim();
    const host = String(b.host || '').trim();
    if (!id || !host) return res.status(400).json({ error: 'id and host are required' });
    if (!SAFE_NAME.test(id)) return res.status(400).json({ error: 'id may contain only letters, digits, dot, underscore, and dash' });
    if (configLocked()) return res.status(423).json({ error: 'Server config is encrypted — edit it in the desktop app.' });

    const config = getConfig();
    let rec = config.servers.find((s) => s.id === id);
    if (!rec) { rec = {}; config.servers.push(rec); }
    rec.id = id;
    rec.name = String(b.name || '').trim() || host;
    rec.host = host;
    if (b.port) {
      const port = Number(b.port);
      if (!Number.isInteger(port) || port < 1 || port > 65535) return res.status(400).json({ error: 'port must be between 1 and 65535' });
      rec.port = port;
    } else {
      delete rec.port;
    }
    if (String(b.user || '').trim()) rec.user = String(b.user).trim(); else delete rec.user;
    if (b.clearPassword) delete rec.password;
    else if (typeof b.password === 'string' && b.password.length) rec.password = b.password;
    const opts = String(b.sshOptions || '').trim();
    if (opts) rec.sshOptions = splitOptions(opts); else delete rec.sshOptions;
    setConfig(persist(config));
    res.json({ ok: true });
  });

  app.delete('/api/servers/:id', (req, res) => {
    if (configLocked()) return res.status(423).json({ error: 'Server config is encrypted — edit it in the desktop app.' });
    const config = getConfig();
    const before = config.servers.length;
    config.servers = config.servers.filter((s) => s.id !== req.params.id);
    setConfig(persist(config));
    res.json({ ok: true, removed: config.servers.length !== before });
  });

  app.get('/api/servers/:id/tmux', async (req, res) => {
    const server = getServer(req.params.id);
    if (!server) return res.status(404).json({ error: 'unknown server' });
    const fmt = '#{session_name}\t#{session_windows}\t#{?session_attached,attached,}';
    const r = await ssh.exec(server, `tmux list-sessions -F '${fmt}'`, { timeout: 8000 });
    if (!r.ok) {
      if (/no server running|no sessions/i.test(r.stderr)) return res.json({ sessions: [] });
      return res.status(200).json({ sessions: [], warning: (r.stderr || 'tmux failed').trim() });
    }
    const sessions = r.stdout.trim().split('\n').filter(Boolean).map((line) => {
      const [name, windows, attached] = line.split('\t');
      return { name, windows: Number(windows) || 0, attached: !!attached };
    });
    res.json({ sessions });
  });

  app.post('/api/servers/:id/connect', async (req, res) => {
    const server = getServer(req.params.id);
    if (!server) return res.status(404).json({ error: 'unknown server' });
    res.json(await ssh.connect(server));
  });

  app.post('/api/servers/:id/disconnect', (req, res) => {
    const server = getServer(req.params.id);
    if (!server) return res.status(404).json({ error: 'unknown server' });
    if (server.local) return res.json({ connected: false });
    const args = ssh.args(server, { preOpts: ['-O', 'exit'] });
    execFile('ssh', args, { timeout: 8000, env: process.env }, () => res.json({ connected: false }));
  });
}
