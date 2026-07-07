// Server managers: Docker containers, listening ports, processes (pm2 + ps)
// and GNU screen sessions — the "what is running in the background?" views.
//
// Every endpoint just runs a small read/action command on the server over the
// shared ControlMaster connection (sshExec) and parses the output to JSON.
// Log-following and screen attach are NOT here: they reuse the WebSocket PTY
// path (see the ws modes in index.js) so they get a real terminal.
import * as pty from 'node-pty';
import { SAFE_NAME, shellQuote as q } from './shell.js';

export { SAFE_NAME };

export function registerManagers({ app, getServer, isPortOpen, ssh }) {
  const withServer = (handler) => async (req, res) => {
    const server = getServer(req.params.id);
    if (!server) return res.status(404).json({ error: 'unknown server' });
    try { await handler(server, req, res); }
    catch (e) { res.status(500).json({ error: e.message }); }
  };

  const missing = (r) => r.code === 127 || /command not found|not found/i.test(r.stderr);
  const fail = (res, r, what) =>
    res.status(500).json({ error: (r.stderr || r.stdout || `${what} failed`).trim().slice(0, 300) });

  // ------------------------------------------------------------ overview ----
  app.get('/api/servers/:id/overview', withServer(async (server, _req, res) => {
    const r = await ssh.exec(server,
      'echo "@host $(hostname)"; ' +
      'echo "@os $(. /etc/os-release 2>/dev/null; echo $PRETTY_NAME)"; ' +
      'echo "@up $(uptime -p 2>/dev/null)"; ' +
      'echo "@load $(cut -d" " -f1-3 /proc/loadavg 2>/dev/null)"; ' +
      'free -b 2>/dev/null | awk \'NR==2{print "@mem",$2,$7}\'; ' +
      'df -B1 / 2>/dev/null | awk \'NR==2{print "@disk",$2,$4}\'');
    if (!r.stdout.trim()) return res.json({ error: (r.stderr || 'unreachable').trim().slice(0, 300) });
    const tag = {};
    for (const line of r.stdout.split('\n')) {
      const m = line.match(/^@(\w+)\s*(.*)$/);
      if (m) tag[m[1]] = m[2].trim();
    }
    const pair = (s) => { const n = (s || '').split(/\s+/).map(Number); return n.length === 2 && n.every(Number.isFinite) ? { total: n[0], available: n[1] } : null; };
    res.json({ host: tag.host || '', os: tag.os || '', uptime: tag.up || '', load: tag.load || '', mem: pair(tag.mem), disk: pair(tag.disk) });
  }));

  // -------------------------------------------------------------- docker ----
  app.get('/api/servers/:id/docker', withServer(async (server, _req, res) => {
    const r = await ssh.exec(server, "docker ps -a --format '{{json .}}'", { timeout: 15000 });
    if (!r.ok) {
      if (missing(r)) return res.json({ available: false, reason: 'docker is not installed on this server' });
      if (/permission denied|dial unix/i.test(r.stderr)) return res.json({ available: false, reason: 'permission denied — add this user to the docker group' });
      return res.json({ available: false, reason: (r.stderr || 'docker failed').trim().slice(0, 300) });
    }
    const containers = r.stdout.split('\n').filter(Boolean)
      .map((l) => { try { return JSON.parse(l); } catch { return null; } })
      .filter(Boolean)
      .map((c) => ({ id: c.ID, name: c.Names, image: c.Image, state: c.State, status: c.Status, ports: c.Ports || '' }));
    res.json({ available: true, containers });
  }));

  // cpu/mem per running container — slow (~2s), so the UI fetches it separately.
  app.get('/api/servers/:id/docker/stats', withServer(async (server, _req, res) => {
    const r = await ssh.exec(server, "docker stats --no-stream --format '{{json .}}'", { timeout: 20000 });
    if (!r.ok) return res.json({ stats: [] });
    const stats = r.stdout.split('\n').filter(Boolean)
      .map((l) => { try { return JSON.parse(l); } catch { return null; } })
      .filter(Boolean)
      .map((s) => ({ name: s.Name, cpu: s.CPUPerc, mem: s.MemUsage }));
    res.json({ stats });
  }));

  app.post('/api/servers/:id/docker/:cid/:action', withServer(async (server, req, res) => {
    const { cid, action } = req.params;
    if (!SAFE_NAME.test(cid)) return res.status(400).json({ error: 'bad container id' });
    if (!['start', 'stop', 'restart', 'rm'].includes(action)) return res.status(400).json({ error: 'bad action' });
    const r = await ssh.exec(server, `docker ${action} ${q(cid)}`, { timeout: 30000 });
    if (!r.ok) return fail(res, r, `docker ${action}`);
    res.json({ ok: true });
  }));

  // --------------------------------------------------------------- ports ----
  // `${serverId}:${remotePort}` -> { localPort, proc, dead } for -L forwards.
  const forwards = new Map();

  app.get('/api/servers/:id/ports', withServer(async (server, _req, res) => {
    const r = await ssh.exec(server, 'ss -tulpn 2>/dev/null || netstat -tulpn 2>/dev/null');
    if (!r.stdout.trim()) return res.json({ available: false, reason: (r.stderr || 'ss/netstat unavailable').trim().slice(0, 300) });
    const ports = [];
    for (const line of r.stdout.split('\n').slice(1)) {
      const cols = line.trim().split(/\s+/);
      if (cols.length < 4 || !/^(tcp|udp)/.test(cols[0])) continue;
      const localCol = cols.find((c) => /:\d+$/.test(c) && !c.startsWith('users:'));
      if (!localCol) continue;
      const cut = localCol.lastIndexOf(':');
      const port = Number(localCol.slice(cut + 1));
      if (!port) continue;
      let pid = null, proc = null;
      const mss = line.match(/users:\(\("([^"]+)",pid=(\d+)/);      // ss format
      const mns = line.match(/\s(\d+)\/([^\s/]+)\s*$/);              // netstat format
      if (mss) { proc = mss[1]; pid = Number(mss[2]); }
      else if (mns) { pid = Number(mns[1]); proc = mns[2]; }
      ports.push({ proto: cols[0], addr: localCol.slice(0, cut), port, pid, process: proc });
    }
    // Collapse the ipv4/ipv6 double listing of the same socket.
    const seen = new Map();
    for (const p of ports) {
      const key = `${p.proto.replace(/6$/, '')}:${p.port}:${p.pid ?? p.process ?? ''}`;
      if (!seen.has(key)) seen.set(key, p);
    }
    const list = [...seen.values()].sort((a, b) => a.port - b.port);
    for (const p of list) {
      const f = forwards.get(`${server.id}:${p.port}`);
      if (f && !f.dead) p.forwardedTo = f.localPort;
    }
    res.json({ available: true, ports: list });
  }));

  // Forward a server-side port to 127.0.0.1 here (ssh -L over the shared
  // connection) — makes a server-local service reachable in the local browser.
  app.post('/api/servers/:id/ports/:port/forward', withServer(async (server, req, res) => {
    if (server.local) return res.status(400).json({ error: 'already local — nothing to forward' });
    const remotePort = Number(req.params.port);
    if (!Number.isInteger(remotePort) || remotePort < 1 || remotePort > 65535) return res.status(400).json({ error: 'bad port' });
    const fkey = `${server.id}:${remotePort}`;
    const existing = forwards.get(fkey);
    if (existing && !existing.dead) return res.json({ ok: true, localPort: existing.localPort });

    // Prefer the same port number locally; fall back to an offset if taken.
    let localPort = remotePort;
    if (await isPortOpen(localPort)) localPort = 20000 + (remotePort % 10000);
    if (await isPortOpen(localPort)) return res.status(500).json({ error: `local ports ${remotePort} and ${localPort} are both in use` });

    const args = ssh.args(server, { extra: ['-N', '-L', `127.0.0.1:${localPort}:127.0.0.1:${remotePort}`] });
    const proc = pty.spawn('ssh', args, { name: 'xterm-color', cols: 80, rows: 24, env: process.env });
    ssh.attachPasswordInjection(proc, server);
    let out = '';
    proc.onData((d) => { out += d; });
    const entry = { localPort, proc, dead: false };
    proc.onExit(() => { entry.dead = true; forwards.delete(fkey); });
    forwards.set(fkey, entry);

    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      if (entry.dead) return res.status(500).json({ error: `forward failed. ${out.trim().slice(0, 300)}` });
      if (await isPortOpen(localPort)) return res.json({ ok: true, localPort });
      await new Promise((r) => setTimeout(r, 150));
    }
    proc.kill();
    forwards.delete(fkey);
    res.status(500).json({ error: 'Timed out starting the forward.' });
  }));

  app.delete('/api/servers/:id/ports/:port/forward', withServer(async (server, req, res) => {
    const f = forwards.get(`${server.id}:${Number(req.params.port)}`);
    if (f) { try { f.proc.kill(); } catch { /* already gone */ } forwards.delete(`${server.id}:${Number(req.params.port)}`); }
    res.json({ ok: true });
  }));

  // Kill a process by pid (used by both the ports and processes views).
  app.post('/api/servers/:id/kill', withServer(async (server, req, res) => {
    const pid = Number(req.body && req.body.pid);
    if (!Number.isInteger(pid) || pid <= 1) return res.status(400).json({ error: 'bad pid' });
    const r = await ssh.exec(server, `kill ${req.body.force ? '-9' : '-15'} ${pid}`);
    if (!r.ok) return fail(res, r, 'kill');
    res.json({ ok: true });
  }));

  // ----------------------------------------------------------- processes ----
  app.get('/api/servers/:id/processes', withServer(async (server, _req, res) => {
    const [pm2r, psr] = await Promise.all([
      ssh.exec(server, 'pm2 jlist 2>/dev/null', { timeout: 15000 }),
      ssh.exec(server, 'ps -eo pid,user:12,%cpu,%mem,etime,args --sort=-%cpu --no-headers | head -40'),
    ]);
    let pm2 = null; // null = pm2 not installed / not usable
    if (pm2r.ok) {
      const i = pm2r.stdout.indexOf('[');
      if (i >= 0) {
        try {
          pm2 = JSON.parse(pm2r.stdout.slice(i)).map((p) => ({
            name: p.name,
            status: p.pm2_env && p.pm2_env.status,
            cpu: p.monit && p.monit.cpu,
            memory: p.monit && p.monit.memory,
            restarts: (p.pm2_env && p.pm2_env.restart_time) || 0,
            uptime: p.pm2_env && p.pm2_env.pm_uptime,
          }));
        } catch { /* unparseable — treat as absent */ }
      }
    }
    const processes = psr.stdout.split('\n').filter(Boolean).map((l) => {
      const m = l.trim().match(/^(\d+)\s+(\S+)\s+([\d.]+)\s+([\d.]+)\s+(\S+)\s+(.*)$/);
      return m && { pid: +m[1], user: m[2], cpu: +m[3], mem: +m[4], time: m[5], cmd: m[6].slice(0, 200) };
    }).filter(Boolean);
    res.json({ pm2, processes });
  }));

  app.post('/api/servers/:id/pm2/:name/:action', withServer(async (server, req, res) => {
    const { name, action } = req.params;
    if (!SAFE_NAME.test(name)) return res.status(400).json({ error: 'bad app name' });
    if (!['start', 'stop', 'restart', 'delete'].includes(action)) return res.status(400).json({ error: 'bad action' });
    const r = await ssh.exec(server, `pm2 ${action} ${q(name)}`, { timeout: 30000 });
    if (!r.ok) return fail(res, r, `pm2 ${action}`);
    res.json({ ok: true });
  }));

  // -------------------------------------------------------------- screen ----
  app.get('/api/servers/:id/screens', withServer(async (server, _req, res) => {
    // screen -ls exits non-zero when there are no sessions — parse stdout anyway.
    const r = await ssh.exec(server, 'screen -ls 2>&1; true');
    if (missing(r) || /command not found/i.test(r.stdout)) {
      return res.json({ available: false, reason: 'screen is not installed on this server' });
    }
    const sessions = [];
    for (const line of r.stdout.split('\n')) {
      const m = line.match(/^\s+(\d+)\.(\S+)\s+.*\((Attached|Detached)\)/i);
      if (m) sessions.push({ pid: +m[1], name: m[2], attached: /attached/i.test(m[3]) });
    }
    res.json({ available: true, sessions });
  }));

  app.post('/api/servers/:id/screens/kill', withServer(async (server, req, res) => {
    const pid = Number(req.body && req.body.pid);
    const name = String((req.body && req.body.name) || '');
    if (!Number.isInteger(pid) || pid <= 1 || !SAFE_NAME.test(name)) return res.status(400).json({ error: 'bad session' });
    const r = await ssh.exec(server, `screen -S ${q(`${pid}.${name}`)} -X quit`);
    if (!r.ok) return fail(res, r, 'screen kill');
    res.json({ ok: true });
  }));
}
