import { contextBridge, ipcRenderer } from 'electron'
import type { MeoworkApi, Unsubscribe } from '../shared/api'

function on<Args extends unknown[]>(channel: string, cb: (...args: Args) => void): Unsubscribe {
  const listener = (_e: Electron.IpcRendererEvent, ...args: unknown[]): void => cb(...(args as Args))
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api: MeoworkApi = {
  vault: {
    status: () => ipcRenderer.invoke('vault:status'),
    create: (password) => ipcRenderer.invoke('vault:create', password),
    unlock: (password) => ipcRenderer.invoke('vault:unlock', password),
    lock: () => ipcRenderer.invoke('vault:lock'),
    changePassword: (current, next) => ipcRenderer.invoke('vault:changePassword', current, next)
  },
  servers: {
    list: () => ipcRenderer.invoke('servers:list'),
    add: (server) => ipcRenderer.invoke('servers:add', server),
    update: (server) => ipcRenderer.invoke('servers:update', server),
    remove: (id) => ipcRenderer.invoke('servers:remove', id)
  },
  ssh: {
    connect: (serverId) => ipcRenderer.invoke('ssh:connect', serverId),
    disconnect: (serverId) => ipcRenderer.invoke('ssh:disconnect', serverId),
    status: (serverId) => ipcRenderer.invoke('ssh:status', serverId),
    onStatus: (cb) => on('conn:status', cb)
  },
  term: {
    open: (serverId, opts) => ipcRenderer.invoke('term:open', serverId, opts),
    write: (termId, data) => ipcRenderer.invoke('term:write', termId, data),
    resize: (termId, cols, rows) => ipcRenderer.invoke('term:resize', termId, cols, rows),
    close: (termId) => ipcRenderer.invoke('term:close', termId),
    onData: (cb) => on('term:data', cb),
    onExit: (cb) => on('term:exit', cb)
  },
  tmux: {
    list: (serverId) => ipcRenderer.invoke('tmux:list', serverId),
    attach: (serverId, session, size) => ipcRenderer.invoke('tmux:attach', serverId, session, size),
    create: (serverId, session, size) => ipcRenderer.invoke('tmux:new', serverId, session, size)
  },
  ports: {
    list: (serverId) => ipcRenderer.invoke('ports:list', serverId)
  },
  proxy: {
    start: (serverId) => ipcRenderer.invoke('proxy:start', serverId),
    stop: (serverId) => ipcRenderer.invoke('proxy:stop', serverId),
    port: (serverId) => ipcRenderer.invoke('proxy:port', serverId)
  },
  procs: {
    pm2List: (serverId) => ipcRenderer.invoke('procs:pm2List', serverId),
    pm2Action: (serverId, id, action) => ipcRenderer.invoke('procs:pm2Action', serverId, id, action),
    systemdList: (serverId, scope) => ipcRenderer.invoke('procs:systemdList', serverId, scope),
    systemdAction: (serverId, scope, unit, action) =>
      ipcRenderer.invoke('procs:systemdAction', serverId, scope, unit, action)
  },
  docker: {
    list: (serverId) => ipcRenderer.invoke('docker:list', serverId),
    action: (serverId, containerId, action) =>
      ipcRenderer.invoke('docker:action', serverId, containerId, action),
    remove: (serverId, containerId) => ipcRenderer.invoke('docker:remove', serverId, containerId)
  },
  system: {
    fonts: () => ipcRenderer.invoke('system:fonts'),
    browsers: () => ipcRenderer.invoke('system:browsers')
  },
  browser: {
    open: (serverId, bin, url) => ipcRenderer.invoke('browser:open', serverId, bin, url)
  },
  window: {
    setFullscreen: (on) => ipcRenderer.invoke('window:setFullscreen', on),
    isFullscreen: () => ipcRenderer.invoke('window:isFullscreen'),
    minimize: () => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('window:toggleMaximize'),
    close: () => ipcRenderer.invoke('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
    onMaximized: (cb) => on('window:maximized', cb)
  },
  sshconfig: {
    hosts: () => ipcRenderer.invoke('sshconfig:hosts'),
    resolve: (host) => ipcRenderer.invoke('sshconfig:resolve', host)
  },
  fs: {
    home: (serverId) => ipcRenderer.invoke('fs:home', serverId),
    list: (serverId, path) => ipcRenderer.invoke('fs:list', serverId, path),
    read: (serverId, path) => ipcRenderer.invoke('fs:read', serverId, path),
    write: (serverId, path, content) => ipcRenderer.invoke('fs:write', serverId, path, content),
    download: (serverId, path) => ipcRenderer.invoke('fs:download', serverId, path)
  }
}

contextBridge.exposeInMainWorld('api', api)
