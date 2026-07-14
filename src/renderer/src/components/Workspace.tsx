import { useEffect, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'motion/react'
import { useStore, type Tab } from './../store'
import { useDrag } from './../useDrag'
import TerminalView from './TerminalView'
import PortsPanel from './PortsPanel'
import FilesPanel from './FilesPanel'
import FileView from './FileView'
import DockerPanel from './DockerPanel'
import ProcsPanel from './ProcsPanel'

// Pane layouts: 1 full, 2 columns, 3 = two top + one wide bottom, 4 = 2x2
const AREAS: Record<number, string> = {
  1: '"a"',
  2: '"a b"',
  3: '"a b" "c c"',
  4: '"a b" "c d"'
}
const AREA = ['a', 'b', 'c', 'd']
const clampFrac = (f: number): number => Math.min(0.85, Math.max(0.15, f))

export default function Workspace(): React.JSX.Element {
  const { tabs, panes, focusedPane, activateTab, closeTab, setFocusedPane, splitPane, closePane, servers } =
    useStore()

  useEffect(() => {
    const off = window.api.term.onExit((termId) => closeTab(termId))
    return off
  }, [closeTab])

  const close = (id: string): void => {
    const tab = tabs.find((t) => t.id === id)
    if (tab?.kind === 'term') void window.api.term.close(tab.termId)
    closeTab(id)
  }

  const content = (tab: Tab, visible: boolean): React.JSX.Element => {
    const serverName = servers.find((s) => s.id === tab.serverId)?.name ?? tab.serverId
    switch (tab.kind) {
      case 'term':
        return <TerminalView termId={tab.termId} visible={visible} />
      case 'ports':
        return <PortsPanel serverId={tab.serverId} visible={visible} />
      case 'files':
        return <FilesPanel serverId={tab.serverId} serverName={serverName} visible={visible} />
      case 'file':
        return <FileView serverId={tab.serverId} path={tab.path} visible={visible} />
      case 'docker':
        return <DockerPanel serverId={tab.serverId} serverName={serverName} visible={visible} />
      case 'procs':
        return <ProcsPanel serverId={tab.serverId} visible={visible} />
    }
  }

  const split = panes.length > 1
  const gridRef = useRef<HTMLDivElement>(null)
  const [col, setCol] = useState(0.5)
  const [row, setRow] = useState(0.5)
  const dragStart = useRef({ col: 0.5, row: 0.5, w: 1, h: 1 })

  const areas = AREAS[panes.length] ?? AREAS[1]
  const cols = panes.length >= 2 ? `${col}fr ${1 - col}fr` : '1fr'
  const rows = panes.length >= 3 ? `${row}fr ${1 - row}fr` : '1fr'

  const captureRect = (): void => {
    const r = gridRef.current?.getBoundingClientRect()
    dragStart.current = { col, row, w: r?.width ?? 1, h: r?.height ?? 1 }
  }
  const onColDrag = useDrag((dx) => setCol(clampFrac(dragStart.current.col + dx / dragStart.current.w)), 'col-resize')
  const onRowDrag = useDrag((_dx, dy) => setRow(clampFrac(dragStart.current.row + dy / dragStart.current.h)), 'row-resize')

  const paneChrome = (index: number): string =>
    split && index === focusedPane
      ? 'outline outline-1 -outline-offset-1 outline-accent/60'
      : split
        ? 'outline outline-1 -outline-offset-1 outline-edge'
        : ''

  const tabIcon = (tab: Tab): string | null =>
    tab.kind === 'ports'
      ? '⇄'
      : tab.kind === 'files'
        ? '🗀'
        : tab.kind === 'file'
          ? '🗎'
          : tab.kind === 'docker'
            ? '◧'
            : tab.kind === 'procs'
              ? '⚙'
              : null

  return (
    <main className="flex min-w-0 flex-1 flex-col">
      {tabs.length > 0 && (
        <div className="flex items-center gap-1 overflow-x-auto border-b border-edge bg-panel px-2 pt-1.5">
          <AnimatePresence initial={false}>
            {tabs.map((tab) => {
              const shownAt = panes.findIndex((p) => p.tabId === tab.id)
              const isFocused = shownAt !== -1 && shownAt === focusedPane
              const icon = tabIcon(tab)
              return (
                <motion.div
                  key={tab.id}
                  layout
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, width: 0 }}
                  className={`group flex shrink-0 cursor-pointer items-center gap-2 rounded-t-lg border border-b-0 px-3 py-1.5 text-xs ${
                    isFocused
                      ? 'border-edge bg-bg text-ink'
                      : shownAt !== -1
                        ? 'border-edge/60 bg-bg/50 text-ink/80'
                        : 'border-transparent text-mute hover:text-ink'
                  }`}
                  onClick={() => activateTab(tab.id)}
                >
                  {icon && <span className="text-accent">{icon}</span>}
                  {split && shownAt !== -1 && (
                    <span className="font-mono text-[9px] text-accent">{shownAt + 1}</span>
                  )}
                  <span className="max-w-40 truncate">{tab.title}</span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      close(tab.id)
                    }}
                    className="rounded text-mute opacity-0 hover:text-danger group-hover:opacity-100"
                  >
                    ✕
                  </button>
                </motion.div>
              )
            })}
          </AnimatePresence>
          <div className="flex-1" />
          <button
            onClick={splitPane}
            disabled={panes.length >= 4}
            className="mb-1 shrink-0 rounded-md px-2 py-1 text-xs text-mute hover:bg-edge hover:text-ink disabled:opacity-30"
            title="Split view (up to 4 panes)"
          >
            ⊞ split
          </button>
        </div>
      )}

      <div
        ref={gridRef}
        className="relative grid min-h-0 flex-1 gap-[2px] bg-edge/60"
        style={{
          gridTemplateAreas: areas,
          gridTemplateColumns: cols,
          gridTemplateRows: rows
        }}
      >
        {/* All tab contents stay mounted under the same parent — moving a tab
            between panes only changes style, so terminals keep their buffer. */}
        {tabs.map((tab) => {
          const paneIdx = panes.findIndex((p) => p.tabId === tab.id)
          const visible = paneIdx !== -1
          return (
            <div
              key={tab.id}
              style={visible ? { gridArea: AREA[paneIdx] } : undefined}
              onMouseDownCapture={() => visible && setFocusedPane(paneIdx)}
              className={`relative min-h-0 min-w-0 bg-bg ${visible ? '' : 'hidden'} ${visible ? paneChrome(paneIdx) : ''}`}
            >
              {content(tab, visible)}
              {visible && split && (
                <button
                  onClick={() => closePane(paneIdx)}
                  className="absolute right-1.5 top-1.5 z-10 rounded-md bg-panel/80 backdrop-blur-sm px-1.5 py-0.5 text-xs text-mute hover:text-danger"
                  title="Close this pane (tab stays open)"
                >
                  ⊟
                </button>
              )}
            </div>
          )
        })}

        {panes.map(
          (pane, i) =>
            pane.tabId === null && (
              <div
                key={`empty-${i}`}
                style={{ gridArea: AREA[i] }}
                onMouseDown={() => setFocusedPane(i)}
                className={`relative flex items-center justify-center bg-bg text-sm text-mute ${paneChrome(i)}`}
              >
                {tabs.length === 0
                  ? 'Connect to a server, then open a shell, tmux session or a panel.'
                  : 'Empty pane — click a tab above to show it here.'}
                {split && (
                  <button
                    onClick={() => closePane(i)}
                    className="absolute right-1.5 top-1.5 rounded-md bg-panel/80 backdrop-blur-sm px-1.5 py-0.5 text-xs text-mute hover:text-danger"
                    title="Close this pane"
                  >
                    ⊟
                  </button>
                )}
              </div>
            )
        )}

        {/* Draggable gutters between panes */}
        {panes.length >= 2 && (
          <div
            onMouseDown={(e) => {
              captureRect()
              onColDrag(e)
            }}
            className="absolute z-20 cursor-col-resize hover:bg-accent/50"
            style={{
              left: `calc(${col * 100}% - 3px)`,
              top: 0,
              width: 6,
              height: panes.length === 3 ? `${row * 100}%` : '100%'
            }}
            title="Drag to resize"
          />
        )}
        {panes.length >= 3 && (
          <div
            onMouseDown={(e) => {
              captureRect()
              onRowDrag(e)
            }}
            className="absolute z-20 cursor-row-resize hover:bg-accent/50"
            style={{ top: `calc(${row * 100}% - 3px)`, left: 0, height: 6, width: '100%' }}
            title="Drag to resize"
          />
        )}
      </div>
    </main>
  )
}
