// SSH utilities: control-socket management, arg building, and password
// injection via PTY (replaces the external sshpass dependency).
//
// Why not sshpass:
//  - sshpass is Linux-only and not always installed (it wasn't even in
//    deb.depends). A missing binary meant vague ENOENT errors.
//  - Even with -e (env var, not argv), the password lives in another
//    process's environment — readable via /proc/<pid>/environ by anything
//    running as the same user.
//
// How PTY injection works:
//  - We already drive ssh through node-pty for interactive sessions (Console,
//    tmux, SOCKS). node-pty gives us a real PTY with full read/write access.
//  - attachPasswordInjection() monitors the PTY output stream for an
//    ssh password/passphrase prompt and writes the stored password + Enter.
//  - For non-interactive exec (managers, tmux list), we rely on the shared
//    ControlMaster being already authenticated by connect/Console. execFile
//    uses BatchMode=yes so it fails fast instead of hanging on a prompt.
//  - The password never leaves Node's memory, never touches argv or another
//    process's environ.

import * as pty from 'node-pty';
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// The control socket that all ssh calls for a server share. Namespaced by
// this process's PID so two running instances never wedge the same master.
export function controlPath(id) {
  return path.join(os.tmpdir(), `tsm-${process.pid}-${id}.ctl`);
}

// Args common to every ssh call for a server. `interactive` adds -tt so a
// real PTY (password prompts, full-screen apps like tmux) works.
export function sshArgs(server, controlPersist, { interactive = false, extra = [], preOpts = [] } = {}) {
  const args = [
    '-o', 'ControlMaster=auto',
    '-o', `ControlPath=${controlPath(server.id)}`,
    '-o', `ControlPersist=${controlPersist}`,
    '-o', 'ServerAliveInterval=30',
  ];
  if (interactive) args.push('-tt');
  if (server.port) args.push('-p', String(server.port));
  for (const opt of server.sshOptions || []) args.push(opt);
  for (const opt of preOpts) args.push(opt);
  args.push(`${server.user ? server.user + '@' : ''}${server.host}`);
  args.push(...extra);
  return args;
}

// Monitor a PTY-spawned ssh process for a password/passphrase prompt and
// inject the stored password. No-op when server has no stored password.
// Detaches after the first injection so MOTD text containing "password:"
// can't trigger a second write.
export function attachPasswordInjection(term, server) {
  if (!server.password) return;
  let buf = '';
  let injected = false;
  let sub = null;
  let exitSub = null;
  let timer = null;
  const dispose = () => {
    if (sub) {
      try { sub.dispose(); } catch { /* ignore */ }
      sub = null;
    }
    if (exitSub) {
      try { exitSub.dispose(); } catch { /* ignore */ }
      exitSub = null;
    }
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };
  const handler = (d) => {
    if (injected) return;
    buf = (buf + d).slice(-4096);
    if (/password:|passphrase:/i.test(buf)) {
      term.write(server.password + '\r');
      injected = true;
      dispose();
    }
  };
  sub = term.onData(handler);
  if (term.onExit) exitSub = term.onExit(dispose);
  timer = setTimeout(dispose, 30000);
  timer.unref?.();
}

// Run a command over ssh and collect output as a promise.
// - Local server: runs bash -lc directly.
// - Remote with no stored password: execFile with BatchMode (fast, no PTY).
// - Remote with stored password: relies on the shared ControlMaster being
//   already authenticated (connect/Console). BatchMode fails fast if the
//   master isn't up — returns a clear "connect first" error.
export function sshExec(server, controlPersist, remote, { timeout = 10000 } = {}) {
  if (server.local) {
    return new Promise((resolve) => {
      const cmd = process.env.SHELL || 'bash';
      execFile(cmd, ['-lc', remote], { timeout, env: process.env, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
        resolve({ ok: !err, stdout: stdout || '', stderr: stderr || '', code: err ? (err.code ?? 1) : 0 });
      });
    });
  }
  const args = sshArgs(server, controlPersist, {
    extra: remote ? [remote] : [],
    preOpts: ['-o', 'BatchMode=yes'],
  });
  return new Promise((resolve) => {
    execFile('ssh', args, { timeout, env: process.env, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      const result = { ok: !err, stdout: stdout || '', stderr: stderr || '', code: err ? (err.code ?? 1) : 0 };
      // If it failed and the master socket doesn't exist, the user hasn't
      // connected yet — give a clear message instead of a cryptic ssh error.
      if (!result.ok && server.password && !fs.existsSync(controlPath(server.id))) {
        result.stderr = 'Not connected — open the console or expand the server in the sidebar first.';
      }
      resolve(result);
    });
  });
}

// Establish (or re-verify) the persistent shared SSH connection. Runs a
// trivial remote command which — with ControlMaster/ControlPersist — leaves
// a background master that all later calls reuse without re-auth.
//
// When a password is stored, uses a PTY with password injection (no sshpass).
// When no password (keys/agent), uses execFile with BatchMode.
export function connectServer(server, controlPersist) {
  return new Promise((resolve) => {
    if (server.local) return resolve({ connected: true });

    // Clear stale control socket (dead master left its file behind).
    checkControlSocket(server);

    if (server.password) {
      const args = sshArgs(server, controlPersist, { extra: ['true'] });
      const term = pty.spawn('ssh', args, { name: 'xterm-256color', cols: 80, rows: 24, env: process.env });
      let done = false;
      attachPasswordInjection(term, server);
      const finish = (result) => { if (done) return; done = true; resolve(result); };
      term.onExit(({ exitCode }) =>
        finish(exitCode === 0 ? { connected: true } : { connected: false, error: 'connection failed' }));
      setTimeout(() => { if (!done) { term.kill(); finish({ connected: false, error: 'timed out' }); } }, 20000);
    } else {
      const args = sshArgs(server, controlPersist, { extra: ['true'], preOpts: ['-o', 'BatchMode=yes'] });
      execFile('ssh', args, { timeout: 20000, env: process.env }, (err, _stdout, stderr) => {
        resolve(err ? { connected: false, error: (stderr || err.message).trim() } : { connected: true });
      });
    }
  });
}

// Check if a control socket has a live master. If the socket file exists but
// no master answers, it's stale — remove it so ssh doesn't refuse to multiplex.
export function checkControlSocket(server) {
  const sock = controlPath(server.id);
  if (!fs.existsSync(sock)) return false;
  const host = `${server.user ? server.user + '@' : ''}${server.host}`;
  try {
    execFileSync('ssh', ['-O', 'check', '-o', `ControlPath=${sock}`, host], { timeout: 3000, stdio: 'ignore' });
    return true;
  } catch {
    try { fs.rmSync(sock, { force: true }); } catch { /* ignore */ }
    return false;
  }
}

// Tear down SSH masters for the given servers on shutdown, so ControlPersist
// masters don't leak as orphaned ssh processes across restarts / reinstalls.
export function shutdownMasters(servers) {
  for (const s of servers || []) {
    const sock = controlPath(s.id);
    if (!fs.existsSync(sock)) continue;
    try { execFileSync('ssh', ['-O', 'exit', '-o', `ControlPath=${sock}`, 'x'], { timeout: 3000, stdio: 'ignore' }); }
    catch { /* already gone */ }
    try { fs.rmSync(sock, { force: true }); } catch { /* ignore */ }
  }
}

// Sweep control sockets left behind by instances that are no longer running
// (a crash, a kill, a reinstall). Ours carry the owning PID: if that PID is
// gone, tell any orphaned master to exit, then delete the stale file.
export function reapStaleSockets() {
  let files = [];
  try { files = fs.readdirSync(os.tmpdir()); } catch { return; }
  for (const f of files) {
    const m = /^tsm-(\d+)-.+\.ctl$/.exec(f);
    if (!m) continue;
    const ownerPid = Number(m[1]);
    if (ownerPid === process.pid) continue;      // our own live socket
    try { process.kill(ownerPid, 0); continue; } // owner alive -> leave it be
    catch (e) { if (e.code !== 'ESRCH') continue; } // exists but not ours -> leave
    const sock = path.join(os.tmpdir(), f);
    try { execFileSync('ssh', ['-O', 'exit', '-o', `ControlPath=${sock}`, 'x'], { timeout: 3000, stdio: 'ignore' }); }
    catch { /* master already dead */ }
    try { fs.rmSync(sock, { force: true }); } catch { /* ignore */ }
  }
}

export function createSSHManager(getControlPersist) {
  return {
    args(server, opts) {
      return sshArgs(server, getControlPersist(), opts);
    },
    exec(server, remote, opts) {
      return sshExec(server, getControlPersist(), remote, opts);
    },
    connect(server) {
      return connectServer(server, getControlPersist());
    },
    attachPasswordInjection,
    reapStaleSockets,
    shutdownMasters,
    controlPath,
  };
}
