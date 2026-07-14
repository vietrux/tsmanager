import { app, ipcMain, type BrowserWindow } from 'electron'
import { join } from 'node:path'
import { vault } from './vault'
import { connections } from './connections'
import { listSessions, quoteSession } from './tmux'
import { listPorts } from './ports'
import { socks } from './socks'
import { homeDir, listDir, readFile, writeFile, downloadFile } from './files'
import { listHosts, resolveHost } from './sshconfig'
import { listContainers, containerAction, removeContainer } from './docker'
import { listPm2, pm2Action, listSystemd, systemdAction } from './procs'
import { listFonts } from './system'
import { detectBrowsers, launchBrowser } from './browsers'
import { localListItem } from './local'
import type { SystemdScope } from '../shared/types'
import { LOCAL_ID, type ServerConfig, type ServerUpdate, type ConnStatusEvent } from '../shared/types'

function toListItem(server: ServerConfig): object {
  const { auth, ...rest } = server
  return { ...rest, authType: auth.type, keyPath: auth.type === 'key' ? auth.keyPath : undefined }
}

export function registerIpc(win: BrowserWindow): void {
  // --- vault ---
  ipcMain.handle('vault:status', () => ({ exists: vault.exists(), unlocked: vault.isUnlocked() }))
  ipcMain.handle('vault:create', (_e, password: string) => vault.create(password))
  ipcMain.handle('vault:unlock', (_e, password: string) => vault.unlock(password))
  ipcMain.handle('vault:changePassword', (_e, current: string, next: string) =>
    vault.changePassword(current, next)
  )
  ipcMain.handle('vault:lock', () => {
    connections.disconnectAll()
    vault.lock()
  })

  // --- servers ---
  // Credentials never reach the renderer; toListItem strips them.
  // The local machine is a built-in entry, pinned first and never in the vault.
  ipcMain.handle('servers:list', () => [localListItem(), ...vault.list().map(toListItem)])
  ipcMain.handle('servers:add', (_e, server: Omit<ServerConfig, 'id'>) =>
    toListItem(vault.add(server))
  )
  ipcMain.handle('servers:update', (_e, server: ServerUpdate) => {
    if (server.id === LOCAL_ID) throw new Error('The local machine entry cannot be edited')
    const existing = vault.get(server.id)
    if (!existing) throw new Error('Unknown server')
    vault.update({ ...server, auth: server.auth ?? existing.auth })
  })
  ipcMain.handle('servers:remove', (_e, id: string) => {
    if (id === LOCAL_ID) throw new Error('The local machine entry cannot be removed')
    connections.disconnect(id)
    vault.remove(id)
  })

  // --- connections ---
  ipcMain.handle('ssh:connect', async (_e, serverId: string) => {
    if (serverId === LOCAL_ID) {
      await connections.connect({ id: LOCAL_ID, name: 'This machine', host: 'localhost', auth: { type: 'auto' } })
      return
    }
    const server = vault.get(serverId)
    if (!server) throw new Error('Unknown server')
    await connections.connect(server)
  })
  ipcMain.handle('ssh:disconnect', (_e, serverId: string) => connections.disconnect(serverId))
  ipcMain.handle('ssh:status', (_e, serverId: string) => connections.status(serverId))

  // --- terminals ---
  ipcMain.handle(
    'term:open',
    (_e, serverId: string, opts: { command?: string; cols: number; rows: number }) =>
      connections.openTerminal(serverId, opts)
  )
  ipcMain.handle('term:write', (_e, termId: string, data: string) =>
    connections.writeTerminal(termId, data)
  )
  ipcMain.handle('term:resize', (_e, termId: string, cols: number, rows: number) =>
    connections.resizeTerminal(termId, cols, rows)
  )
  ipcMain.handle('term:close', (_e, termId: string) => connections.closeTerminal(termId))

  // --- tmux ---
  ipcMain.handle('tmux:list', (_e, serverId: string) => listSessions(serverId))
  ipcMain.handle(
    'tmux:attach',
    (_e, serverId: string, session: string, size: { cols: number; rows: number }) =>
      connections.openTerminal(serverId, {
        command: `tmux attach -t ${quoteSession(session)}`,
        ...size
      })
  )
  ipcMain.handle(
    'tmux:new',
    (_e, serverId: string, session: string, size: { cols: number; rows: number }) =>
      connections.openTerminal(serverId, {
        command: `tmux new-session -A -s ${quoteSession(session)}`,
        ...size
      })
  )

  // --- ports & proxy ---
  ipcMain.handle('ports:list', (_e, serverId: string) => listPorts(serverId))
  ipcMain.handle('proxy:start', (_e, serverId: string) => socks.start(serverId))
  ipcMain.handle('proxy:stop', (_e, serverId: string) => socks.stop(serverId))
  ipcMain.handle('proxy:port', (_e, serverId: string) => socks.port(serverId))

  // --- processes (pm2 + systemd) ---
  ipcMain.handle('procs:pm2List', (_e, serverId: string) => listPm2(serverId))
  ipcMain.handle(
    'procs:pm2Action',
    (_e, serverId: string, id: number, action: 'start' | 'stop' | 'restart' | 'delete') =>
      pm2Action(serverId, id, action)
  )
  ipcMain.handle('procs:systemdList', (_e, serverId: string, scope: SystemdScope) =>
    listSystemd(serverId, scope)
  )
  ipcMain.handle(
    'procs:systemdAction',
    (_e, serverId: string, scope: SystemdScope, unit: string, action: 'start' | 'stop' | 'restart') =>
      systemdAction(serverId, scope, unit, action)
  )

  // --- docker ---
  ipcMain.handle('docker:list', (_e, serverId: string) => listContainers(serverId))
  ipcMain.handle(
    'docker:action',
    (_e, serverId: string, containerId: string, action: 'start' | 'stop' | 'restart') =>
      containerAction(serverId, containerId, action)
  )
  ipcMain.handle('docker:remove', (_e, serverId: string, containerId: string) =>
    removeContainer(serverId, containerId)
  )

  // --- system / window ---
  ipcMain.handle('system:fonts', () => listFonts())
  ipcMain.handle('system:browsers', () => detectBrowsers())
  ipcMain.handle('browser:open', async (_e, serverId: string, bin: string, url?: string) => {
    const port = await socks.start(serverId)
    const profileDir = join(app.getPath('temp'), `meowork-browser-${serverId.replace(/[^\w.-]/g, '_')}`)
    launchBrowser({ bin, socksPort: port, profileDir, url: url?.trim() || 'about:blank' })
    return port
  })
  ipcMain.handle('window:setFullscreen', (_e, on: boolean) => win.setFullScreen(on))
  ipcMain.handle('window:isFullscreen', () => win.isFullScreen())
  ipcMain.handle('window:minimize', () => win.minimize())
  ipcMain.handle('window:toggleMaximize', () =>
    win.isMaximized() ? win.unmaximize() : win.maximize()
  )
  ipcMain.handle('window:close', () => win.close())
  ipcMain.handle('window:isMaximized', () => win.isMaximized())
  win.on('maximize', () => win.webContents.send('window:maximized', true))
  win.on('unmaximize', () => win.webContents.send('window:maximized', false))

  // --- ssh config ---
  ipcMain.handle('sshconfig:hosts', () => listHosts())
  ipcMain.handle('sshconfig:resolve', (_e, host: string) => resolveHost(host))

  // --- files (SFTP) ---
  ipcMain.handle('fs:home', (_e, serverId: string) => homeDir(serverId))
  ipcMain.handle('fs:list', (_e, serverId: string, path: string) => listDir(serverId, path))
  ipcMain.handle('fs:read', (_e, serverId: string, path: string) => readFile(serverId, path))
  ipcMain.handle('fs:write', (_e, serverId: string, path: string, content: string) =>
    writeFile(serverId, path, content)
  )
  ipcMain.handle('fs:download', (_e, serverId: string, path: string) =>
    downloadFile(win, serverId, path)
  )

  // --- events: main -> renderer ---
  connections.on('status', (ev: ConnStatusEvent) => {
    if (!win.isDestroyed()) win.webContents.send('conn:status', ev)
  })
  connections.on('term:data', (termId: string, data: Uint8Array) => {
    if (!win.isDestroyed()) win.webContents.send('term:data', termId, data)
  })
  connections.on('term:exit', (termId: string) => {
    if (!win.isDestroyed()) win.webContents.send('term:exit', termId)
  })
}
