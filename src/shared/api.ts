import type {
  ServerConfig,
  ServerListItem,
  ServerUpdate,
  ConnStatus,
  ConnStatusEvent,
  TmuxSession,
  VaultStatus,
  PortInfo,
  FileEntry,
  ReadResult,
  DockerContainer,
  Pm2Process,
  SystemdUnit,
  SystemdScope,
  BrowserInfo
} from './types'

export type Unsubscribe = () => void

export interface TermSize {
  cols: number
  rows: number
}

/** The contextBridge API exposed to the renderer as `window.api`. */
export interface MeoworkApi {
  vault: {
    status: () => Promise<VaultStatus>
    create: (password: string) => Promise<void>
    unlock: (password: string) => Promise<boolean>
    lock: () => Promise<void>
    /** Re-key the vault; resolves false if the current password is wrong. */
    changePassword: (current: string, next: string) => Promise<boolean>
  }
  servers: {
    list: () => Promise<ServerListItem[]>
    add: (server: Omit<ServerConfig, 'id'>) => Promise<ServerListItem>
    update: (server: ServerUpdate) => Promise<void>
    remove: (id: string) => Promise<void>
  }
  ssh: {
    connect: (serverId: string) => Promise<void>
    disconnect: (serverId: string) => Promise<void>
    status: (serverId: string) => Promise<ConnStatus>
    onStatus: (cb: (ev: ConnStatusEvent) => void) => Unsubscribe
  }
  term: {
    open: (serverId: string, opts: TermSize & { command?: string }) => Promise<string>
    write: (termId: string, data: string) => Promise<void>
    resize: (termId: string, cols: number, rows: number) => Promise<void>
    close: (termId: string) => Promise<void>
    onData: (cb: (termId: string, data: Uint8Array) => void) => Unsubscribe
    onExit: (cb: (termId: string) => void) => Unsubscribe
  }
  tmux: {
    list: (serverId: string) => Promise<TmuxSession[]>
    attach: (serverId: string, session: string, size: TermSize) => Promise<string>
    create: (serverId: string, session: string, size: TermSize) => Promise<string>
  }
  ports: {
    list: (serverId: string) => Promise<PortInfo[]>
  }
  proxy: {
    /** Start (or return the existing) SOCKS5 proxy; resolves to its local port. */
    start: (serverId: string) => Promise<number>
    stop: (serverId: string) => Promise<void>
    /** Local SOCKS port if running, else null. */
    port: (serverId: string) => Promise<number | null>
  }
  procs: {
    pm2List: (serverId: string) => Promise<Pm2Process[]>
    pm2Action: (
      serverId: string,
      id: number,
      action: 'start' | 'stop' | 'restart' | 'delete'
    ) => Promise<void>
    systemdList: (serverId: string, scope: SystemdScope) => Promise<SystemdUnit[]>
    systemdAction: (
      serverId: string,
      scope: SystemdScope,
      unit: string,
      action: 'start' | 'stop' | 'restart'
    ) => Promise<void>
  }
  docker: {
    list: (serverId: string) => Promise<DockerContainer[]>
    action: (serverId: string, containerId: string, action: 'start' | 'stop' | 'restart') => Promise<void>
    remove: (serverId: string, containerId: string) => Promise<void>
  }
  system: {
    /** Font families installed on this machine (fontconfig). */
    fonts: () => Promise<string[]>
    /** Chromium-family browsers found on this machine. */
    browsers: () => Promise<BrowserInfo[]>
  }
  browser: {
    /** Ensure the SOCKS proxy is up, then open `bin` at `url` (fresh isolated profile). Resolves the SOCKS port. */
    open: (serverId: string, bin: string, url?: string) => Promise<number>
  }
  window: {
    setFullscreen: (on: boolean) => Promise<void>
    isFullscreen: () => Promise<boolean>
    minimize: () => Promise<void>
    toggleMaximize: () => Promise<void>
    close: () => Promise<void>
    isMaximized: () => Promise<boolean>
    onMaximized: (cb: (maximized: boolean) => void) => Unsubscribe
  }
  sshconfig: {
    /** Concrete Host aliases from ~/.ssh/config (and its Includes). */
    hosts: () => Promise<string[]>
    /** Options that would apply to a host, lowercased key -> values. */
    resolve: (host: string) => Promise<Record<string, string[]>>
  }
  fs: {
    home: (serverId: string) => Promise<string>
    list: (serverId: string, path: string) => Promise<FileEntry[]>
    read: (serverId: string, path: string) => Promise<ReadResult>
    write: (serverId: string, path: string, content: string) => Promise<void>
    /** Save-dialog + download; resolves to the local path, or null if cancelled. */
    download: (serverId: string, path: string) => Promise<string | null>
  }
}
