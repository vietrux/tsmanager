import { exec as cpExec } from 'node:child_process'
import { connect as netConnect, type Socket } from 'node:net'
import { homedir, hostname, userInfo } from 'node:os'
import fs from 'node:fs'
import * as pty from '@lydell/node-pty'
import type { ClientChannel, SFTPWrapper } from 'ssh2'
import { LOCAL_ID, type ServerListItem } from '../shared/types'

/**
 * Local-machine backend: the same operations the ssh2 connection provides,
 * implemented with node APIs so "This machine" needs no loopback SSH.
 */

export function localListItem(): ServerListItem {
  return {
    id: LOCAL_ID,
    name: 'This machine',
    host: hostname(),
    username: userInfo().username,
    authType: 'auto',
    local: true
  }
}

/** Mirror of ConnectionManager.exec for the local machine. */
export function localExec(
  command: string
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    cpExec(command, { maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      const code = err ? (typeof err.code === 'number' ? err.code : 1) : 0
      resolve({ code, stdout, stderr })
    })
  })
}

export interface LocalPty {
  write: (data: string) => void
  resize: (cols: number, rows: number) => void
  close: () => void
  onData: (cb: (data: Uint8Array) => void) => void
  onExit: (cb: () => void) => void
}

/** Spawn the user's shell (or `command` in it) on a real PTY. */
export function localPty(opts: { command?: string; cols: number; rows: number }): LocalPty {
  const shell = userInfo().shell || process.env.SHELL || '/bin/bash'
  const args = opts.command ? ['-c', opts.command] : []
  const p = pty.spawn(shell, args, {
    name: 'xterm-256color',
    cols: opts.cols,
    rows: opts.rows,
    cwd: homedir(),
    env: process.env as Record<string, string>
  })
  return {
    write: (data) => p.write(data),
    resize: (cols, rows) => p.resize(cols, rows),
    close: () => p.kill(),
    onData: (cb) => p.onData((d) => cb(new Uint8Array(Buffer.from(d)))),
    onExit: (cb) => p.onExit(() => cb())
  }
}

/**
 * node:fs adapter covering the SFTP subset files.ts and the mfs:// protocol
 * use (realpath, readdir, stat, createReadStream, writeFile, fastGet), so
 * they work on the local machine unchanged. attrs.mtime is in seconds, like
 * SFTP. Structurally cast — never a full SFTPWrapper.
 */
export function localSftp(): SFTPWrapper {
  type Cb<T> = (err: Error | null, res: T) => void
  const attrsOf = (st: fs.Stats): { mode: number; size: number; mtime: number } => ({
    mode: st.mode,
    size: st.size,
    mtime: Math.floor(st.mtimeMs / 1000)
  })

  const adapter = {
    realpath(path: string, cb: Cb<string>): void {
      fs.realpath(path === '.' ? homedir() : path, cb)
    },
    stat(path: string, cb: Cb<{ mode: number; size: number; mtime: number }>): void {
      fs.stat(path, (err, st) => (err ? cb(err, null!) : cb(null, attrsOf(st))))
    },
    readdir(
      path: string,
      cb: Cb<Array<{ filename: string; attrs: { mode: number; size: number; mtime: number } }>>
    ): void {
      fs.readdir(path, (err, names) => {
        if (err) return cb(err, null!)
        Promise.all(
          names.map(
            (name) =>
              new Promise<{ filename: string; attrs: ReturnType<typeof attrsOf> } | null>(
                (resolve) =>
                  fs.lstat(`${path === '/' ? '' : path}/${name}`, (e, st) =>
                    resolve(e ? null : { filename: name, attrs: attrsOf(st) })
                  )
              )
          )
        ).then((entries) => cb(null, entries.filter((e) => e !== null)))
      })
    },
    createReadStream(path: string, options?: { start?: number; end?: number }): fs.ReadStream {
      return fs.createReadStream(path, options)
    },
    writeFile(path: string, content: string, cb: (err: Error | null) => void): void {
      fs.writeFile(path, content, cb)
    },
    fastGet(src: string, dst: string, cb: (err: Error | null) => void): void {
      fs.copyFile(src, dst, cb)
    }
  }
  return adapter as unknown as SFTPWrapper
}

/**
 * Local stand-in for an ssh2 forwarded channel: a plain TCP / unix socket.
 * Consumers (socks.ts, docker.ts) only use duplex-stream methods plus
 * close(), which net.Socket lacks — aliased to destroy().
 */
function asChannel(sock: Socket): Promise<ClientChannel> {
  return new Promise((resolve, reject) => {
    sock.once('connect', () => {
      ;(sock as unknown as { close: () => void }).close = () => sock.destroy()
      resolve(sock as unknown as ClientChannel)
    })
    sock.once('error', reject)
  })
}

export function localForwardOut(dstHost: string, dstPort: number): Promise<ClientChannel> {
  return asChannel(netConnect(dstPort, dstHost))
}

export function localForwardStreamLocal(socketPath: string): Promise<ClientChannel> {
  return asChannel(netConnect(socketPath))
}
