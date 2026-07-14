import { createServer, type Server, type Socket } from 'node:net'
import { connections } from './connections'

/**
 * Minimal SOCKS5 server (CONNECT only, no auth) bound to 127.0.0.1.
 * Every connection is tunneled through the server's ssh2 connection with
 * forwardOut — equivalent to `ssh -D`, so a browser pointed at it sees the
 * network from the remote server's point of view (including its localhost).
 */
class SocksManager {
  private proxies = new Map<string, { server: Server; port: number }>()

  constructor() {
    connections.on('status', (ev: { serverId: string; status: string }) => {
      if (ev.status === 'disconnected' || ev.status === 'error') this.stop(ev.serverId)
    })
  }

  port(serverId: string): number | null {
    return this.proxies.get(serverId)?.port ?? null
  }

  async start(serverId: string): Promise<number> {
    const existing = this.proxies.get(serverId)
    if (existing) return existing.port

    const server = createServer((socket) => this.handle(socket, serverId))
    server.on('error', () => this.stop(serverId))

    const port = await new Promise<number>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address()
        if (addr && typeof addr === 'object') resolve(addr.port)
        else reject(new Error('Failed to bind SOCKS proxy'))
      })
    })

    this.proxies.set(serverId, { server, port })
    return port
  }

  stop(serverId: string): void {
    const proxy = this.proxies.get(serverId)
    if (!proxy) return
    proxy.server.close()
    this.proxies.delete(serverId)
  }

  private handle(socket: Socket, serverId: string): void {
    socket.on('error', () => socket.destroy())
    let buf = Buffer.alloc(0)
    let stage: 'greeting' | 'request' = 'greeting'

    const onData = (chunk: Buffer): void => {
      buf = Buffer.concat([buf, chunk])

      if (stage === 'greeting') {
        if (buf.length < 2) return
        const nMethods = buf[1]
        if (buf.length < 2 + nMethods) return
        if (buf[0] !== 5) return void socket.destroy()
        socket.write(Buffer.from([5, 0])) // no auth
        buf = buf.subarray(2 + nMethods)
        stage = 'request'
      }

      if (stage === 'request') {
        if (buf.length < 4) return
        if (buf[0] !== 5) return void socket.destroy()
        if (buf[1] !== 1) return this.refuse(socket, 7) // only CONNECT

        const atyp = buf[3]
        let host: string
        let consumed: number
        if (atyp === 1) {
          if (buf.length < 10) return
          host = `${buf[4]}.${buf[5]}.${buf[6]}.${buf[7]}`
          consumed = 10
        } else if (atyp === 3) {
          if (buf.length < 5 || buf.length < 5 + buf[4] + 2) return
          host = buf.subarray(5, 5 + buf[4]).toString('utf8')
          consumed = 5 + buf[4] + 2
        } else if (atyp === 4) {
          if (buf.length < 22) return
          const groups: string[] = []
          for (let i = 0; i < 16; i += 2) groups.push(buf.readUInt16BE(4 + i).toString(16))
          host = groups.join(':')
          consumed = 22
        } else {
          return this.refuse(socket, 8)
        }

        const port = buf.readUInt16BE(consumed - 2)
        const early = buf.subarray(consumed)
        socket.removeListener('data', onData)
        socket.pause()

        connections
          .forwardOut(serverId, host, port)
          .then((channel) => {
            if (socket.destroyed) return void channel.close()
            socket.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]))
            if (early.length) channel.write(early)
            channel.on('error', () => socket.destroy())
            socket.pipe(channel).pipe(socket)
            socket.resume()
          })
          .catch(() => this.refuse(socket, 5))
      }
    }

    socket.on('data', onData)
  }

  private refuse(socket: Socket, code: number): void {
    if (!socket.destroyed) {
      socket.end(Buffer.from([5, code, 0, 1, 0, 0, 0, 0, 0, 0]))
    }
  }
}

export const socks = new SocksManager()
