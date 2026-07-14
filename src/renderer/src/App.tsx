import { useEffect, useRef, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import { useStore } from './store'
import { useSettings } from './settings'
import { useDrag } from './useDrag'
import UnlockScreen from './components/UnlockScreen'
import Sidebar from './components/Sidebar'
import Workspace from './components/Workspace'
import TitleBar from './components/TitleBar'

const SIDEBAR_MIN = 200
const SIDEBAR_MAX = 520

export default function App(): React.JSX.Element {
  const { vaultChecked, unlocked, setVault, setServers, setConnStatus } = useStore()
  const { theme, uiFontSize, fullscreen, bgOpacity } = useSettings()
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const saved = Number(localStorage.getItem('sidebarWidth'))
    return saved >= SIDEBAR_MIN && saved <= SIDEBAR_MAX ? saved : 288
  })
  const widthAtDragStart = useRef(sidebarWidth)

  const onResize = useDrag((dx) => {
    const next = Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, widthAtDragStart.current + dx))
    setSidebarWidth(next)
    localStorage.setItem('sidebarWidth', String(next))
  }, 'col-resize')

  // Apply appearance settings to the document / window.
  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])
  useEffect(() => {
    document.documentElement.style.fontSize = `${uiFontSize}px`
  }, [uiFontSize])
  useEffect(() => {
    document.documentElement.style.setProperty('--bg-alpha', String(bgOpacity / 100))
  }, [bgOpacity])
  useEffect(() => {
    void window.api.window.setFullscreen(fullscreen)
  }, [fullscreen])

  useEffect(() => {
    window.api.vault.status().then(({ exists, unlocked }) => setVault(exists, unlocked))
    const off = window.api.ssh.onStatus((ev) =>
      setConnStatus(ev.serverId, ev.status, ev.error, ev.warnings)
    )
    return off
  }, [setVault, setConnStatus])

  useEffect(() => {
    if (unlocked) window.api.servers.list().then(setServers)
  }, [unlocked, setServers])

  if (!vaultChecked) return <div className="h-full" />

  return (
    <div className="flex h-full flex-col">
      {!fullscreen && <TitleBar />}
      <div className="min-h-0 flex-1">
        <AnimatePresence mode="wait">
          {!unlocked ? (
            <UnlockScreen key="unlock" />
          ) : (
            <div key="app" className="flex h-full">
              <div style={{ width: sidebarWidth }} className="shrink-0">
                <Sidebar />
              </div>
              <div
                onMouseDown={(e) => {
                  widthAtDragStart.current = sidebarWidth
                  onResize(e)
                }}
                className="group w-1 shrink-0 cursor-col-resize bg-edge hover:bg-accent/60"
                title="Drag to resize sidebar"
              />
              <Workspace />
            </div>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}
