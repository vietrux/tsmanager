import { WebSocket, WebSocketServer } from 'ws';
import * as pty from 'node-pty';
import os from 'node:os';
import { SAFE_NAME, shellQuote as q } from './shell.js';
import { isAllowedOrigin } from './security.js';

export function buildTerminalCommand(mode, session) {
  if (mode === 'tmux' && session) {
    return `tmux new-session -A -s ${q(session)}`;
  }
  const safeModes = ['screen', 'screen-new', 'docker-logs', 'docker-exec', 'pm2-logs'];
  if (safeModes.includes(mode) && !SAFE_NAME.test(session || '')) return false;
  if (mode === 'screen') {
    return `screen -x ${q(session)} || screen -r ${q(session)}`;
  }
  if (mode === 'screen-new') {
    return `screen -S ${q(session)}`;
  }
  if (mode === 'docker-logs') {
    return `docker logs -f --tail 200 ${q(session)}`;
  }
  if (mode === 'docker-exec') {
    return `docker exec -it ${q(session)} sh -c 'command -v bash >/dev/null 2>&1 && exec bash || exec sh'`;
  }
  if (mode === 'pm2-logs') {
    return `pm2 logs ${q(session)} --lines 100`;
  }
  return null;
}

export function registerTerminalWebSocket({ server, getServer, localServer, ssh }) {
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    verifyClient: ({ origin }, done) => done(isAllowedOrigin(origin), 403, 'Forbidden'),
  });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url, 'http://localhost');
    const id = url.searchParams.get('server');
    const mode = url.searchParams.get('mode') || 'console';
    const session = url.searchParams.get('session');
    const cols = Number(url.searchParams.get('cols')) || 80;
    const rows = Number(url.searchParams.get('rows')) || 24;

    const srv = mode === 'local' ? localServer : getServer(id);
    if (!srv) { ws.send('\r\n[tsmanager] unknown server\r\n'); ws.close(); return; }

    const cmdStr = buildTerminalCommand(mode, session);
    if (cmdStr === false) {
      ws.send('\r\n[tsmanager] bad target name\r\n');
      ws.close();
      return;
    }

    let term;
    if (srv.local) {
      const shell = process.env.SHELL || 'bash';
      term = pty.spawn(shell, cmdStr ? ['-lc', cmdStr] : ['-l'], { name: 'xterm-256color', cols, rows, cwd: os.homedir(), env: process.env });
    } else {
      const args = ssh.args(srv, { interactive: true, extra: cmdStr ? [cmdStr] : [] });
      term = pty.spawn('ssh', args, { name: 'xterm-256color', cols, rows, env: process.env });
      ssh.attachPasswordInjection(term, srv);
    }

    term.onData((d) => { if (ws.readyState === WebSocket.OPEN) ws.send(d); });
    term.onExit(() => { if (ws.readyState === WebSocket.OPEN) ws.close(); });

    ws.on('message', (data, isBinary) => {
      if (isBinary) { term.write(data.toString('utf8')); return; }
      try {
        const m = JSON.parse(data.toString());
        if (m.t === 'r') term.resize(m.cols, m.rows);
      } catch { /* ignore */ }
    });
    ws.on('close', () => { try { term.kill(); } catch { /* already gone */ } });
    ws.on('error', () => { try { term.kill(); } catch { /* already gone */ } });
  });

  return wss;
}
