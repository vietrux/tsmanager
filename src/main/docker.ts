import http from 'node:http'
import type { Socket } from 'node:net'
import { connections } from './connections'
import type { DockerContainer } from '../shared/types'

const DOCKER_SOCK = '/var/run/docker.sock'

/**
 * Speaks the Docker Engine API over the server's unix socket, forwarded
 * through the SSH connection — no docker CLI parsing, no local docker.
 * One forwarded channel per request (no keep-alive).
 */
async function request(
  serverId: string,
  method: string,
  path: string
): Promise<{ status: number; body: string }> {
  let channel
  try {
    channel = await connections.forwardStreamLocal(serverId, DOCKER_SOCK)
  } catch (e) {
    throw new Error(
      `Cannot reach ${DOCKER_SOCK} on the server — is Docker running and is your SSH user in the "docker" group? (${e instanceof Error ? e.message : e})`
    )
  }

  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        // ssh2 channels are duplex streams; http accepts them as sockets
        createConnection: () => channel as unknown as Socket,
        method,
        path,
        headers: { Host: 'docker' }
      },
      (res) => {
        let body = ''
        res.on('data', (d: Buffer) => (body += d.toString()))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }))
      }
    )
    req.on('error', reject)
    req.end()
  })
}

function errorOf(body: string, fallback: string): string {
  try {
    return (JSON.parse(body) as { message?: string }).message ?? fallback
  } catch {
    return fallback
  }
}

export async function listContainers(serverId: string): Promise<DockerContainer[]> {
  const { status, body } = await request(serverId, 'GET', '/containers/json?all=true')
  if (status !== 200) throw new Error(errorOf(body, `Docker API returned ${status}`))

  interface RawContainer {
    Id: string
    Names: string[]
    Image: string
    State: string
    Status: string
    Ports: Array<{ IP?: string; PrivatePort: number; PublicPort?: number; Type: string }>
  }
  const raw = JSON.parse(body) as RawContainer[]
  return raw.map((c) => ({
    id: c.Id.slice(0, 12),
    name: c.Names[0]?.replace(/^\//, '') ?? c.Id.slice(0, 12),
    image: c.Image,
    state: c.State,
    status: c.Status,
    ports: c.Ports.filter((p) => p.IP !== '::').map((p) => ({
      private: p.PrivatePort,
      public: p.PublicPort,
      type: p.Type
    }))
  }))
}

export async function containerAction(
  serverId: string,
  containerId: string,
  action: 'start' | 'stop' | 'restart'
): Promise<void> {
  const { status, body } = await request(
    serverId,
    'POST',
    `/containers/${encodeURIComponent(containerId)}/${action}`
  )
  // 204 = done, 304 = already in that state
  if (status !== 204 && status !== 304) {
    throw new Error(errorOf(body, `${action} failed (${status})`))
  }
}

export async function removeContainer(serverId: string, containerId: string): Promise<void> {
  const { status, body } = await request(
    serverId,
    'DELETE',
    `/containers/${encodeURIComponent(containerId)}?force=true`
  )
  if (status !== 204) throw new Error(errorOf(body, `remove failed (${status})`))
}
