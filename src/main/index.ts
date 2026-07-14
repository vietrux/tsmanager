import { app, BrowserWindow, shell } from 'electron'
import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { registerIpc } from './ipc'
import { connections } from './connections'
import { registerFileScheme, registerFileProtocol } from './files'

registerFileScheme()

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    show: false,
    transparent: true,
    frame: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  registerIpc(win)

  win.on('ready-to-show', () => {
    win.show()
    enableBlurBehind(win)
  })

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

/**
 * Ask the compositor to blur what's behind the window. KWin (X11) reads the
 * _KDE_NET_WM_BLUR_BEHIND_REGION property; elsewhere this silently no-ops and
 * the window is merely translucent.
 */
function enableBlurBehind(win: BrowserWindow): void {
  if (process.platform !== 'linux' || process.env['XDG_SESSION_TYPE'] === 'wayland') return
  try {
    const xid = win.getNativeWindowHandle().readUInt32LE(0)
    execFile(
      'xprop',
      ['-id', String(xid), '-f', '_KDE_NET_WM_BLUR_BEHIND_REGION', '32c', '-set', '_KDE_NET_WM_BLUR_BEHIND_REGION', '0'],
      () => {}
    )
  } catch {
    // xprop missing or non-X11 handle — no compositor blur, keep going.
  }
}

app.whenReady().then(() => {
  registerFileProtocol()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  connections.disconnectAll()
  app.quit()
})
