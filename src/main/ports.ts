import { connections } from './connections'
import type { PortInfo } from '../shared/types'

const PROC_RE = /\("([^"]+)",pid=(\d+)/

/**
 * List listening TCP / bound UDP sockets via `ss -tulpnH`.
 * Process names are only visible for the SSH user's own processes unless root.
 */
export async function listPorts(serverId: string): Promise<PortInfo[]> {
  const { code, stdout, stderr } = await connections.exec(serverId, 'ss -tulpnH')
  if (code !== 0) throw new Error(stderr.trim() || `ss exited with code ${code}`)

  const seen = new Set<string>()
  const ports: PortInfo[] = []

  for (const line of stdout.split('\n')) {
    if (!line.trim()) continue
    const cols = line.trim().split(/\s+/)
    // Netid State Recv-Q Send-Q Local:Port Peer:Port [Process]
    if (cols.length < 6) continue
    const proto = cols[0].startsWith('udp') ? 'udp' : 'tcp'
    const local = cols[4]
    const sep = local.lastIndexOf(':')
    if (sep === -1) continue
    const addr = local.slice(0, sep)
    const port = Number(local.slice(sep + 1))
    if (!Number.isFinite(port)) continue

    const procMatch = line.match(PROC_RE)
    const key = `${proto}:${addr}:${port}`
    if (seen.has(key)) continue
    seen.add(key)

    ports.push({
      proto,
      addr,
      port,
      process: procMatch?.[1],
      pid: procMatch ? Number(procMatch[2]) : undefined
    })
  }

  return ports.sort((a, b) => a.port - b.port || (a.proto < b.proto ? -1 : 1))
}
