import { Client, type ClientChannel, type ConnectConfig, type SFTPWrapper } from 'ssh2'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { Duplex } from 'node:stream'
import { readFileSync, existsSync } from 'node:fs'
import { userInfo } from 'node:os'
import { EventEmitter } from 'node:events'
import { randomBytes } from 'node:crypto'
import { resolveHost, expandTilde } from './sshconfig'
import { localExec, localPty, localSftp, localForwardOut, localForwardStreamLocal } from './local'
import { LOCAL_ID, type ServerConfig, type ConnStatus } from '../shared/types'

/** OpenSSH option names we can map onto ssh2's ConnectConfig. */
const SUPPORTED_OPTIONS = new Set([
  'hostname', 'user', 'port', 'identityfile', 'proxycommand', 'connecttimeout',
  'serveraliveinterval', 'compression', 'ciphers', 'macs', 'kexalgorithms',
  'hostkeyalgorithms', 'identityagent'
])

const DEFAULT_KEYS = ['~/.ssh/id_ed25519', '~/.ssh/id_ecdsa', '~/.ssh/id_rsa']

interface SshConnection {
  kind: 'ssh'
  client: Client
  proxy: ChildProcessWithoutNullStreams | null
  status: ConnStatus
  sftp?: Promise<SFTPWrapper>
}

/** The local machine — no transport, "connected" is just a flag. */
interface LocalConnection {
  kind: 'local'
  status: ConnStatus
}

type Connection = SshConnection | LocalConnection

interface Terminal {
  serverId: string
  write: (data: string) => void
  resize: (cols: number, rows: number) => void
  close: () => void
}

/**
 * One multiplexed ssh2 Client per server; terminals, execs (and later SFTP /
 * port forwards) are channels on that single connection.
 *
 * Events:
 *   'status'    (ev: ConnStatusEvent)
 *   'term:data' (termId: string, data: Uint8Array)
 *   'term:exit' (termId: string)
 */
class ConnectionManager extends EventEmitter {
  private conns = new Map<string, Connection>()
  private terms = new Map<string, Terminal>()

  status(serverId: string): ConnStatus {
    return this.conns.get(serverId)?.status ?? 'disconnected'
  }

  async connect(server: ServerConfig): Promise<void> {
    if (this.conns.get(server.id)?.status === 'connected') return
    this.disconnect(server.id)

    if (server.id === LOCAL_ID) {
      this.conns.set(LOCAL_ID, { kind: 'local', status: 'connected' })
      this.emit('status', { serverId: LOCAL_ID, status: 'connected' })
      return
    }

    const client = new Client()
    let proxy: ChildProcessWithoutNullStreams | null = null
    const warnings: string[] = []

    // Precedence: explicit form fields > extra options > ~/.ssh/config > defaults
    const merged = { ...resolveHost(server.host) }
    for (const [k, v] of Object.entries(server.options ?? {})) {
      const key = k.toLowerCase()
      if (!SUPPORTED_OPTIONS.has(key)) {
        warnings.push(`option "${k}" is not supported and was ignored`)
        continue
      }
      merged[key] = v.split(/\s+/)
    }
    const first = (k: string): string | undefined => merged[k]?.[0]

    const host = first('hostname') ?? server.host
    const port = server.port ?? (first('port') ? Number(first('port')) : 22)
    const username = server.username || first('user') || userInfo().username
    const proxyCommand = server.proxyCommand ?? merged['proxycommand']?.join(' ')

    const config: ConnectConfig = {
      host,
      port,
      username,
      readyTimeout: first('connecttimeout') ? Number(first('connecttimeout')) * 1000 : 30_000,
      keepaliveInterval: first('serveraliveinterval')
        ? Number(first('serveraliveinterval')) * 1000
        : 15_000,
      keepaliveCountMax: 3
    }
    if (/^(yes|true)$/i.test(first('compression') ?? '')) {
      config.algorithms = { ...config.algorithms, compress: ['zlib@openssh.com', 'zlib', 'none'] }
    }

    const algoMap = { ciphers: 'cipher', macs: 'hmac', kexalgorithms: 'kex', hostkeyalgorithms: 'serverHostKey' }
    for (const [opt, algoKey] of Object.entries(algoMap)) {
      const val = merged[opt]?.join('')
      if (!val) continue
      if (/^[+\-^]/.test(val)) {
        warnings.push(`${opt}: +/-/^ prefixes are not supported, option ignored`)
        continue
      }
      config.algorithms = { ...config.algorithms, [algoKey]: val.split(',') }
    }

    const agentSock = first('identityagent')
      ? expandTilde(first('identityagent')!)
      : process.env.SSH_AUTH_SOCK

    switch (server.auth.type) {
      case 'password':
        config.password = server.auth.password
        break
      case 'key':
        config.privateKey = readFileSync(expandTilde(server.auth.keyPath))
        if (server.auth.passphrase) config.passphrase = server.auth.passphrase
        break
      case 'agent':
        config.agent = agentSock
        break
      case 'auto': {
        const candidates = [...(merged['identityfile'] ?? []), ...DEFAULT_KEYS]
        const found = candidates.map(expandTilde).find(existsSync)
        if (found) config.privateKey = readFileSync(found)
        if (agentSock) config.agent = agentSock
        if (!found && !agentSock) {
          warnings.push('auto auth: no usable key found and no SSH agent running')
        }
        break
      }
    }

    if (proxyCommand) {
      const cmd = proxyCommand
        .replaceAll('%h', host)
        .replaceAll('%p', String(port))
        .replaceAll('%r', username)
      proxy = spawn(cmd, { shell: true, stdio: ['pipe', 'pipe', 'pipe'] })
      proxy.stderr.on('data', (d: Buffer) => {
        console.error(`[proxy ${server.name}]`, d.toString().trim())
      })
      // @types/node models Duplex.from with web streams only; Node accepts
      // a { readable, writable } pair of node streams at runtime.
      config.sock = Duplex.from({
        readable: proxy.stdout,
        writable: proxy.stdin
      } as unknown as AsyncIterable<Buffer>)
    }

    const conn: SshConnection = { kind: 'ssh', client, proxy, status: 'connecting' }
    this.conns.set(server.id, conn)
    this.emit('status', { serverId: server.id, status: 'connecting' })

    await new Promise<void>((resolve, reject) => {
      client.on('ready', () => {
        conn.status = 'connected'
        this.emit('status', {
          serverId: server.id,
          status: 'connected',
          warnings: warnings.length ? warnings : undefined
        })
        resolve()
      })
      client.on('error', (err) => {
        conn.status = 'error'
        this.emit('status', { serverId: server.id, status: 'error', error: err.message })
        reject(err)
      })
      client.on('close', () => {
        if (conn.status !== 'error') {
          conn.status = 'disconnected'
          this.emit('status', { serverId: server.id, status: 'disconnected' })
        }
        proxy?.kill()
        for (const [termId, term] of this.terms) {
          if (term.serverId === server.id) {
            this.terms.delete(termId)
            this.emit('term:exit', termId)
          }
        }
      })
      client.connect(config)
    })
  }

  disconnect(serverId: string): void {
    const conn = this.conns.get(serverId)
    if (!conn) return
    this.conns.delete(serverId)
    if (conn.kind === 'local') {
      // No transport to tear down; close terminals and report ourselves
      // (SSH gets both via the client 'close' event).
      for (const term of this.terms.values()) {
        if (term.serverId === serverId) term.close()
      }
      if (conn.status === 'connected') {
        this.emit('status', { serverId, status: 'disconnected' })
      }
      return
    }
    conn.client.end()
    conn.proxy?.kill()
  }

  disconnectAll(): void {
    for (const id of this.conns.keys()) this.disconnect(id)
  }

  /** Run a non-interactive command, capture output. */
  exec(serverId: string, command: string): Promise<{ code: number; stdout: string; stderr: string }> {
    const conn = this.requireConn(serverId)
    if (conn.kind === 'local') return localExec(command)
    return new Promise((resolve, reject) => {
      conn.client.exec(command, (err, stream) => {
        if (err) return reject(err)
        let stdout = ''
        let stderr = ''
        stream.on('data', (d: Buffer) => (stdout += d.toString()))
        stream.stderr.on('data', (d: Buffer) => (stderr += d.toString()))
        stream.on('close', (code: number | null) => resolve({ code: code ?? 0, stdout, stderr }))
      })
    })
  }

  /** One SFTP channel per connection, opened lazily and reused. */
  sftp(serverId: string): Promise<SFTPWrapper> {
    const conn = this.requireConn(serverId)
    if (conn.kind === 'local') return Promise.resolve(localSftp())
    if (!conn.sftp) {
      conn.sftp = new Promise((resolve, reject) => {
        conn.client.sftp((err, sftp) => {
          if (err) {
            conn.sftp = undefined
            return reject(err)
          }
          sftp.on('close', () => (conn.sftp = undefined))
          resolve(sftp)
        })
      })
    }
    return conn.sftp
  }

  /** Forward to a unix socket on the server (OpenSSH streamlocal extension). */
  forwardStreamLocal(serverId: string, socketPath: string): Promise<ClientChannel> {
    const conn = this.requireConn(serverId)
    if (conn.kind === 'local') return localForwardStreamLocal(socketPath)
    return new Promise((resolve, reject) => {
      conn.client.openssh_forwardOutStreamLocal(socketPath, (err, channel) =>
        err ? reject(err) : resolve(channel)
      )
    })
  }

  /** Open a direct-tcpip channel to a host as seen from the server. */
  forwardOut(serverId: string, dstHost: string, dstPort: number): Promise<ClientChannel> {
    const conn = this.requireConn(serverId)
    if (conn.kind === 'local') return localForwardOut(dstHost, dstPort)
    return new Promise((resolve, reject) => {
      conn.client.forwardOut('127.0.0.1', 0, dstHost, dstPort, (err, channel) =>
        err ? reject(err) : resolve(channel)
      )
    })
  }

  /**
   * Open an interactive terminal: a login shell, or `command` on a PTY
   * (e.g. `tmux attach -t main`). Returns the terminal id.
   */
  openTerminal(
    serverId: string,
    opts: { command?: string; cols: number; rows: number }
  ): Promise<string> {
    const conn = this.requireConn(serverId)
    const termId = randomBytes(6).toString('hex')

    if (conn.kind === 'local') {
      const local = localPty(opts)
      this.terms.set(termId, {
        serverId,
        write: local.write,
        resize: local.resize,
        close: local.close
      })
      local.onData((d) => this.emit('term:data', termId, d))
      local.onExit(() => {
        this.terms.delete(termId)
        this.emit('term:exit', termId)
      })
      return Promise.resolve(termId)
    }

    const pty = { term: 'xterm-256color', cols: opts.cols, rows: opts.rows }

    const attach = (channel: ClientChannel): void => {
      this.terms.set(termId, {
        serverId,
        write: (data) => channel.write(data),
        resize: (cols, rows) => channel.setWindow(rows, cols, 0, 0),
        close: () => channel.close()
      })
      channel.on('data', (d: Buffer) => this.emit('term:data', termId, new Uint8Array(d)))
      channel.stderr.on('data', (d: Buffer) => this.emit('term:data', termId, new Uint8Array(d)))
      channel.on('close', () => {
        this.terms.delete(termId)
        this.emit('term:exit', termId)
      })
    }

    return new Promise((resolve, reject) => {
      const cb = (err: Error | undefined, channel: ClientChannel): void => {
        if (err) return reject(err)
        attach(channel)
        resolve(termId)
      }
      if (opts.command) {
        conn.client.exec(opts.command, { pty }, cb)
      } else {
        conn.client.shell(pty, cb)
      }
    })
  }

  writeTerminal(termId: string, data: string): void {
    this.terms.get(termId)?.write(data)
  }

  resizeTerminal(termId: string, cols: number, rows: number): void {
    this.terms.get(termId)?.resize(cols, rows)
  }

  closeTerminal(termId: string): void {
    this.terms.get(termId)?.close()
  }

  private requireConn(serverId: string): Connection {
    const conn = this.conns.get(serverId)
    if (!conn || conn.status !== 'connected') throw new Error('Not connected')
    return conn
  }
}

export const connections = new ConnectionManager()
