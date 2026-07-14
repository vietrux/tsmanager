import { connections } from './connections'
import type { Pm2Process, SystemdUnit, SystemdScope } from '../shared/types'

function sh(s: string): string {
  return `'${s.replaceAll("'", `'\\''`)}'`
}

/** systemctl --user over non-interactive SSH needs the runtime dir set. */
export function systemctlCmd(scope: SystemdScope): string {
  return scope === 'user' ? 'XDG_RUNTIME_DIR=/run/user/$(id -u) systemctl --user' : 'systemctl'
}

export function journalctlCmd(scope: SystemdScope): string {
  return scope === 'user' ? 'XDG_RUNTIME_DIR=/run/user/$(id -u) journalctl --user' : 'journalctl'
}

interface RawPm2 {
  pm_id: number
  name: string
  pid?: number
  monit?: { cpu?: number; memory?: number }
  pm2_env?: { status?: string; restart_time?: number; pm_uptime?: number }
}

export function parsePm2Jlist(stdout: string): Pm2Process[] {
  // pm2 sometimes prints update notices before the JSON — start at the array
  const start = stdout.indexOf('[')
  if (start === -1) return []
  const raw = JSON.parse(stdout.slice(start)) as RawPm2[]
  return raw.map((p) => ({
    id: p.pm_id,
    name: p.name,
    pid: p.pid ?? 0,
    status: p.pm2_env?.status ?? 'unknown',
    cpu: p.monit?.cpu ?? 0,
    memory: p.monit?.memory ?? 0,
    restarts: p.pm2_env?.restart_time ?? 0,
    /** ms epoch of last start; 0 when not running */
    uptime: p.pm2_env?.pm_uptime ?? 0
  }))
}

export async function listPm2(serverId: string): Promise<Pm2Process[]> {
  const { code, stdout } = await connections.exec(serverId, 'pm2 jlist 2>/dev/null')
  if (code !== 0) {
    const probe = await connections.exec(serverId, 'command -v pm2 >/dev/null 2>&1; echo $?')
    throw new Error(
      probe.stdout.trim() !== '0' ? 'pm2 is not installed on this server' : 'pm2 jlist failed'
    )
  }
  return parsePm2Jlist(stdout)
}

export async function pm2Action(
  serverId: string,
  id: number,
  action: 'start' | 'stop' | 'restart' | 'delete'
): Promise<void> {
  const { code, stdout } = await connections.exec(serverId, `pm2 ${action} ${id} 2>&1`)
  if (code !== 0) throw new Error(stdout.trim().slice(0, 300) || `pm2 ${action} failed`)
}

interface RawUnit {
  unit: string
  active: string
  sub: string
  description: string
}

export function parseUnitsPlain(stdout: string): SystemdUnit[] {
  return stdout
    .split('\n')
    .map((l) => l.trim().replace(/^[^\w@.-]+/, ''))
    .filter(Boolean)
    .map((line) => {
      const cols = line.split(/\s+/)
      const [unit, , active, sub, ...desc] = cols
      return { unit, active, sub, description: desc.join(' ') }
    })
    .filter((u) => u.unit?.endsWith('.service'))
}

export async function listSystemd(serverId: string, scope: SystemdScope): Promise<SystemdUnit[]> {
  const c = systemctlCmd(scope)
  const base = `list-units --type=service --all --no-pager`
  const r = await connections.exec(serverId, `${c} ${base} --output=json 2>/dev/null`)
  if (r.code === 0 && r.stdout.trim().startsWith('[')) {
    const raw = JSON.parse(r.stdout) as RawUnit[]
    return raw.map((u) => ({ unit: u.unit, active: u.active, sub: u.sub, description: u.description }))
  }
  // Older systemd without --output=json
  const p = await connections.exec(serverId, `${c} ${base} --no-legend --plain 2>/dev/null`)
  if (p.code !== 0) {
    throw new Error(
      scope === 'user'
        ? 'No systemd user session on this server (try "loginctl enable-linger")'
        : 'systemctl failed — is this a systemd distro?'
    )
  }
  return parseUnitsPlain(p.stdout)
}

export async function systemdAction(
  serverId: string,
  scope: SystemdScope,
  unit: string,
  action: 'start' | 'stop' | 'restart'
): Promise<void> {
  const { code, stdout } = await connections.exec(
    serverId,
    `${systemctlCmd(scope)} ${action} ${sh(unit)} 2>&1`
  )
  if (code !== 0) throw new Error(stdout.trim().slice(0, 300) || `systemctl ${action} failed`)
}
