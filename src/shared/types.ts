/** Reserved server id for the built-in local machine entry (no SSH involved). */
export const LOCAL_ID = 'local'

export type AuthConfig =
  | { type: 'password'; password: string }
  | { type: 'key'; keyPath: string; passphrase?: string }
  | { type: 'agent' }
  /** IdentityFile from ~/.ssh/config, falling back to default key names, plus the agent. */
  | { type: 'auto' }

export interface ServerConfig {
  id: string
  name: string
  /** Hostname, or a Host alias from ~/.ssh/config. */
  host: string
  /** Unset = Port from ssh config, else 22. */
  port?: number
  /** Unset = User from ssh config, else the local username. */
  username?: string
  auth: AuthConfig
  /** OpenSSH-style ProxyCommand, supports %h %p %r tokens. Unset = from ssh config. */
  proxyCommand?: string
  /** Extra OpenSSH-style options (e.g. ServerAliveInterval: "30"). Override ssh config. */
  options?: Record<string, string>
}

export type ConnStatus = 'disconnected' | 'connecting' | 'connected' | 'error'

export interface ConnStatusEvent {
  serverId: string
  status: ConnStatus
  error?: string
  /** Non-fatal notes from connecting, e.g. ignored unsupported options. */
  warnings?: string[]
}

export interface TmuxSession {
  name: string
  windows: number
  attached: boolean
  createdAt: number
}

export interface VaultStatus {
  exists: boolean
  unlocked: boolean
}

export interface BrowserInfo {
  /** Stable browser family id, e.g. 'chrome'. */
  id: string
  /** Display name, e.g. 'Google Chrome'. */
  name: string
  /** Resolved executable path. */
  bin: string
}

export interface PortInfo {
  proto: 'tcp' | 'udp'
  addr: string
  port: number
  process?: string
  pid?: number
}

export interface DockerContainer {
  /** Short (12-char) container id. */
  id: string
  name: string
  image: string
  /** running | exited | paused | created | restarting | dead */
  state: string
  /** Human status, e.g. "Up 3 days". */
  status: string
  ports: Array<{ private: number; public?: number; type: string }>
}

export interface Pm2Process {
  id: number
  name: string
  pid: number
  /** online | stopped | errored | launching | unknown */
  status: string
  /** Percent. */
  cpu: number
  /** Bytes. */
  memory: number
  restarts: number
  /** ms-epoch of the last start; 0 when not running. */
  uptime: number
}

export type SystemdScope = 'system' | 'user'

export interface SystemdUnit {
  unit: string
  /** active | inactive | failed | activating … */
  active: string
  /** running | exited | dead | failed … */
  sub: string
  description: string
}

export interface FileEntry {
  name: string
  type: 'file' | 'dir' | 'symlink'
  size: number
  mtime: number
  /** For symlinks: true when the link target is a directory. */
  targetDir?: boolean
}

export interface ReadResult {
  /** UTF-8 content; absent when the file is binary. */
  content?: string
  size: number
  /** True when the file was larger than the edit cap and was cut off. */
  truncated: boolean
  binary: boolean
}

/** Server as exposed to the renderer — credentials stripped. */
export interface ServerListItem extends Omit<ServerConfig, 'auth'> {
  authType: AuthConfig['type']
  /** Present for key auth (the path is not a secret; the passphrase never leaves main). */
  keyPath?: string
  /** True for the built-in local machine entry — not stored in the vault, not editable. */
  local?: true
}

/** Update payload: omitted auth means "keep the stored credentials". */
export type ServerUpdate = Omit<ServerConfig, 'auth'> & { auth?: AuthConfig }
