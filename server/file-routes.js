import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { shellQuote as q } from './shell.js';

const TEXT_LIMIT = 512 * 1024;
const IMAGE_LIMIT = 4 * 1024 * 1024;

const TEXT_MIME = new Set([
  'application/json',
  'application/javascript',
  'application/x-javascript',
  'application/xml',
  'application/x-sh',
  'application/x-shellscript',
  'application/x-yaml',
  'application/yaml',
]);

const TEXT_EXT = new Set([
  '.conf', '.config', '.css', '.csv', '.env', '.gitignore', '.html', '.ini',
  '.js', '.json', '.jsx', '.log', '.md', '.mjs', '.py', '.rb', '.rs', '.sh',
  '.sql', '.toml', '.ts', '.tsx', '.txt', '.xml', '.yaml', '.yml',
]);

function runFile(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, opts, (err, stdout, stderr) => {
      resolve({ ok: !err, stdout: stdout || '', stderr: stderr || '', code: err ? (err.code ?? 1) : 0 });
    });
  });
}

function commandExists(cmd) {
  try {
    execFileSync('sh', ['-lc', `command -v ${q(cmd)} >/dev/null 2>&1`], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

async function remoteCommandExists(ssh, server, cmd) {
  if (server.local) return commandExists(cmd);
  const r = await ssh.exec(server, `command -v ${q(cmd)} >/dev/null 2>&1`, { timeout: 8000 });
  return r.ok;
}

function pathExpr(value) {
  return value ? q(value) : '"${HOME:-.}"';
}

function parseListOutput(stdout) {
  const parts = stdout.split('\0');
  if (parts[0] !== 'DIR') throw new Error('unexpected file list response');
  const dir = parts[1] || '';
  const entries = [];
  for (let i = 2; i + 4 < parts.length; i += 5) {
    const name = parts[i];
    if (!name) continue;
    entries.push({
      name,
      path: parts[i + 1],
      type: parts[i + 2] === 'd' ? 'dir' : parts[i + 2] === 'l' ? 'link' : 'file',
      size: Number(parts[i + 3]) || 0,
      mtime: Number(parts[i + 4]) || 0,
    });
  }
  entries.sort((a, b) => {
    if (a.type === 'dir' && b.type !== 'dir') return -1;
    if (a.type !== 'dir' && b.type === 'dir') return 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });
  return { path: dir, parent: dir && dir !== '/' ? path.posix.dirname(dir) : null, entries };
}

function listCommand(targetPath) {
  return [
    `p=${pathExpr(targetPath)}`,
    'if [ ! -e "$p" ]; then echo "not found" >&2; exit 2; fi',
    'if [ ! -d "$p" ]; then echo "not a directory" >&2; exit 3; fi',
    'dir=$(cd "$p" 2>/dev/null && pwd -P) || exit 4',
    'printf "DIR\\0%s\\0" "$dir"',
    'find "$dir" -mindepth 1 -maxdepth 1 -printf "%f\\0%p\\0%y\\0%s\\0%T@\\0" 2>/dev/null',
  ].join('; ');
}

function statCommand(targetPath) {
  return [
    `p=${q(targetPath)}`,
    'if [ ! -e "$p" ]; then echo "not found" >&2; exit 2; fi',
    'type=file',
    '[ -d "$p" ] && type=dir',
    'size=$(wc -c < "$p" 2>/dev/null | tr -d " " || printf 0)',
    'mime=$(file -b --mime-type "$p" 2>/dev/null || true)',
    '[ -n "$mime" ] || mime=application/octet-stream',
    'base=$(basename "$p")',
    'real=$(cd "$(dirname "$p")" 2>/dev/null && printf "%s/%s" "$(pwd -P)" "$base")',
    'printf "STAT\\0%s\\0%s\\0%s\\0%s\\0%s\\0" "$type" "$size" "$mime" "$base" "$real"',
  ].join('; ');
}

function parseStat(stdout) {
  const parts = stdout.split('\0');
  if (parts[0] !== 'STAT') throw new Error('unexpected file stat response');
  return {
    type: parts[1],
    size: Number(parts[2]) || 0,
    mime: parts[3] || 'application/octet-stream',
    name: parts[4] || 'download',
    path: parts[5] || '',
  };
}

export function isTextPreview(name, mime) {
  return String(mime || '').startsWith('text/') || TEXT_MIME.has(mime) || TEXT_EXT.has(path.extname(name || '').toLowerCase());
}

export function isImagePreview(mime) {
  return /^image\/(png|jpe?g|gif|webp|svg\+xml)$/i.test(mime || '');
}

function previewLimit(stat) {
  if (isImagePreview(stat.mime)) return IMAGE_LIMIT;
  if (isTextPreview(stat.name, stat.mime)) return TEXT_LIMIT;
  return 0;
}

function base64Command(targetPath, limit) {
  return [
    `p=${q(targetPath)}`,
    `size=$(wc -c < "$p" 2>/dev/null | tr -d " " || printf 0)`,
    `if [ "$size" -gt ${limit} ]; then echo "too large" >&2; exit 7; fi`,
    'base64 "$p"',
  ].join('; ');
}

async function statPath(ssh, server, targetPath) {
  const r = await ssh.exec(server, statCommand(targetPath), { timeout: 10000 });
  if (!r.ok) throw new Error((r.stderr || 'stat failed').trim().slice(0, 300));
  return parseStat(r.stdout);
}

function sshHost(server) {
  return `${server.user ? `${server.user}@` : ''}${server.host}`;
}

function scpOptions(ssh, server) {
  const args = ssh.args(server);
  const out = [];
  for (let i = 0; i < args.length - 1; i++) {
    if (args[i] === '-p') {
      out.push('-P', args[++i]);
    } else {
      out.push(args[i]);
    }
  }
  return { args: out };
}

function shellArg(value) {
  return q(value);
}

function rsyncShell(ssh, server) {
  const args = ssh.args(server).slice(0, -1);
  return ['ssh', ...args].map(shellArg).join(' ');
}

function scpRemotePath(server, targetPath) {
  return `${sshHost(server)}:${q(targetPath)}`;
}

async function ensureRemoteReady(ssh, server) {
  if (server.local) return;
  const r = await ssh.connect(server);
  if (!r.connected) throw new Error(r.error || 'not connected - open the console first to authenticate');
}

async function copyRemotePath({ ssh, server, targetPath, stage }) {
  await ensureRemoteReady(ssh, server);

  const hasLocalRsync = commandExists('rsync');
  const hasRemoteRsync = hasLocalRsync && await remoteCommandExists(ssh, server, 'rsync');
  if (hasLocalRsync && hasRemoteRsync) {
    const source = `${sshHost(server)}:${targetPath}`;
    const args = ['-az', '--protect-args', '-e', rsyncShell(ssh, server), source, `${stage}/`];
    const r = await runFile('rsync', args, { timeout: 5 * 60 * 1000, maxBuffer: 1024 * 1024 });
    if (r.ok) return 'rsync';
    throw new Error((r.stderr || 'rsync failed').trim().slice(0, 500));
  }

  if (commandExists('scp')) {
    const { args } = scpOptions(ssh, server);
    const r = await runFile('scp', ['-r', ...args, scpRemotePath(server, targetPath), stage], {
      timeout: 5 * 60 * 1000,
      maxBuffer: 1024 * 1024,
    });
    if (r.ok) return 'scp';
    throw new Error((r.stderr || 'scp failed').trim().slice(0, 500));
  }

  throw new Error('Neither rsync nor scp is available locally.');
}

function safeDownloadName(name, fallback = 'download') {
  const clean = String(name || fallback).replace(/[\/\\\0]/g, '_').trim();
  return clean || fallback;
}

function archiveDirectory(dir, name) {
  return new Promise((resolve, reject) => {
    const archive = path.join(os.tmpdir(), `tsm-${Date.now()}-${safeDownloadName(name)}.tar.gz`);
    execFile('tar', ['-czf', archive, '-C', path.dirname(dir), path.basename(dir)], (err, _stdout, stderr) => {
      if (err) reject(new Error((stderr || err.message).trim()));
      else resolve(archive);
    });
  });
}

function cleanup(paths) {
  for (const p of paths) {
    try { fs.rmSync(p, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

function sendDownload(res, file, name, cleanupPaths) {
  res.download(file, name, (err) => {
    cleanup(cleanupPaths);
    if (err && !res.headersSent) res.status(500).json({ error: err.message });
  });
}

export function registerFileRoutes({ app, getServer, ssh }) {
  const withServer = (handler) => async (req, res) => {
    const server = getServer(req.params.id);
    if (!server) return res.status(404).json({ error: 'unknown server' });
    try { await handler(server, req, res); }
    catch (e) { res.status(500).json({ error: e.message }); }
  };

  app.get('/api/servers/:id/files', withServer(async (server, req, res) => {
    const targetPath = typeof req.query.path === 'string' ? req.query.path : '';
    const r = await ssh.exec(server, listCommand(targetPath), { timeout: 15000 });
    if (!r.ok) return res.status(400).json({ error: (r.stderr || 'list failed').trim().slice(0, 300) });
    res.json(parseListOutput(r.stdout));
  }));

  app.get('/api/servers/:id/files/view', withServer(async (server, req, res) => {
    const targetPath = typeof req.query.path === 'string' ? req.query.path : '';
    if (!targetPath) return res.status(400).json({ error: 'path is required' });
    const stat = await statPath(ssh, server, targetPath);
    if (stat.type !== 'file') return res.status(400).json({ error: 'only regular files can be previewed' });

    const limit = previewLimit(stat);
    if (!limit) return res.json({ ...stat, type: 'unsupported' });
    if (stat.size > limit) return res.json({ ...stat, type: 'too_large', limit });

    const r = await ssh.exec(server, base64Command(targetPath, limit), { timeout: 20000 });
    if (!r.ok) return res.status(400).json({ error: (r.stderr || 'read failed').trim().slice(0, 300) });
    const data = Buffer.from(r.stdout.replace(/\s+/g, ''), 'base64');
    if (isImagePreview(stat.mime)) {
      return res.json({ ...stat, type: 'image', dataUrl: `data:${stat.mime};base64,${data.toString('base64')}` });
    }
    res.json({ ...stat, type: 'text', text: data.toString('utf8') });
  }));

  app.get('/api/servers/:id/files/download', withServer(async (server, req, res) => {
    const targetPath = typeof req.query.path === 'string' ? req.query.path : '';
    if (!targetPath) return res.status(400).json({ error: 'path is required' });
    const stat = await statPath(ssh, server, targetPath);
    const name = safeDownloadName(stat.name, stat.type === 'dir' ? 'folder' : 'file');

    if (server.local) {
      if (stat.type === 'dir') {
        const archive = await archiveDirectory(stat.path || targetPath, name);
        return sendDownload(res, archive, `${name}.tar.gz`, [archive]);
      }
      return sendDownload(res, stat.path || targetPath, name, []);
    }

    const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'tsm-download-'));
    let archive = null;
    try {
      await copyRemotePath({ ssh, server, targetPath, stage });
      const entries = fs.readdirSync(stage);
      if (!entries.length) throw new Error('download produced no files');
      const staged = path.join(stage, entries[0]);
      const st = fs.statSync(staged);
      if (st.isDirectory()) {
        archive = await archiveDirectory(staged, entries[0]);
        return sendDownload(res, archive, `${safeDownloadName(entries[0])}.tar.gz`, [stage, archive]);
      }
      return sendDownload(res, staged, safeDownloadName(entries[0], name), [stage]);
    } catch (e) {
      cleanup([stage, archive].filter(Boolean));
      throw e;
    }
  }));
}
