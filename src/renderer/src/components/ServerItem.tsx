import { useState } from 'react'
import { motion, AnimatePresence } from 'motion/react'
import { useStore } from './../store'
import type { ServerListItem } from '../../../shared/types'

const DOT: Record<string, string> = {
  connected: 'bg-accent',
  connecting: 'bg-yellow-400 animate-pulse',
  error: 'bg-danger',
  disconnected: 'bg-zinc-600'
}

export default function ServerItem({
  server,
}: {
  server: ServerListItem
}): React.JSX.Element {
  const {
    connStatus,
    connError,
    connWarnings,
    tmuxSessions,
    setTmuxSessions,
    addTab,
    setConnStatus
  } = useStore()
  const status = connStatus[server.id] ?? 'disconnected'
  const sessions = tmuxSessions[server.id] ?? []
  const [busy, setBusy] = useState(false)
  const [newSession, setNewSession] = useState('')

  const refreshTmux = async (): Promise<void> => {
    setTmuxSessions(server.id, await window.api.tmux.list(server.id))
  }

  const connect = async (): Promise<void> => {
    setBusy(true)
    try {
      await window.api.ssh.connect(server.id)
      await refreshTmux()
    } catch (e) {
      setConnStatus(server.id, 'error', e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const openShell = async (): Promise<void> => {
    const termId = await window.api.term.open(server.id, { cols: 80, rows: 24 })
    addTab({ kind: 'term', id: termId, termId, serverId: server.id, title: server.name })
  }

  const attach = async (name: string): Promise<void> => {
    const termId = await window.api.tmux.attach(server.id, name, { cols: 80, rows: 24 })
    addTab({ kind: 'term', id: termId, termId, serverId: server.id, title: `${server.name} · ${name}` })
  }

  const createSession = async (): Promise<void> => {
    const name = newSession.trim()
    if (!name) return
    const termId = await window.api.tmux.create(server.id, name, { cols: 80, rows: 24 })
    addTab({ kind: 'term', id: termId, termId, serverId: server.id, title: `${server.name} · ${name}` })
    setNewSession('')
    await refreshTmux()
  }

  const openPorts = (): void => {
    addTab({
      kind: 'ports',
      id: `ports-${server.id}`,
      serverId: server.id,
      title: `${server.name} · ports`
    })
  }

  const openFiles = (): void => {
    addTab({
      kind: 'files',
      id: `files-${server.id}`,
      serverId: server.id,
      title: `${server.name} · files`
    })
  }

  const openDocker = (): void => {
    addTab({
      kind: 'docker',
      id: `docker-${server.id}`,
      serverId: server.id,
      title: `${server.name} · docker`
    })
  }

  const openProcs = (): void => {
    addTab({
      kind: 'procs',
      id: `procs-${server.id}`,
      serverId: server.id,
      title: `${server.name} · procs`
    })
  }

  return (
    <div className="group mb-1 rounded-lg px-2 py-2 hover:bg-edge/40">
      <div className="flex items-center gap-2">
        <span className={`h-2 w-2 shrink-0 rounded-full ${DOT[status]}`} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{server.name}</div>
          <div className="truncate text-xs text-mute">
            {server.username ? `${server.username}@` : ''}
            {server.host}
          </div>
        </div>
        {status === 'connected' ? (
          <button
            onClick={() => void window.api.ssh.disconnect(server.id)}
            className="rounded px-1.5 py-0.5 text-xs text-mute hover:text-danger"
            title="Disconnect"
          >
            ✕
          </button>
        ) : (
          <>
            <button
              onClick={() => void connect()}
              disabled={busy || status === 'connecting'}
              className="rounded-md bg-accent-dim px-2 py-1 text-xs text-accent hover:brightness-125 disabled:opacity-40"
            >
              {status === 'connecting' ? '…' : 'Connect'}
            </button>
          </>
        )}
      </div>

      {status === 'error' && connError[server.id] && (
        <div className="mt-1 pl-4 text-xs text-danger">{connError[server.id]}</div>
      )}
      {status === 'connected' &&
        connWarnings[server.id]?.map((w) => (
          <div key={w} className="mt-1 pl-4 text-xs text-yellow-500/80">
            ⚠ {w}
          </div>
        ))}

      <AnimatePresence>
        {status === 'connected' && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden pl-4"
          >
            <div className="mt-2 flex flex-wrap items-center gap-1 pr-1">
              <button
                onClick={() => void openShell()}
                className="rounded-md px-1.5 py-0.5 text-xs text-mute hover:bg-edge hover:text-ink"
              >
                + shell
              </button>
              <button
                onClick={openPorts}
                className="rounded-md px-1.5 py-0.5 text-xs text-mute hover:bg-edge hover:text-ink"
                title="Open ports & SOCKS proxy"
              >
                ⇄ ports
              </button>
              <button
                onClick={openFiles}
                className="rounded-md px-1.5 py-0.5 text-xs text-mute hover:bg-edge hover:text-ink"
                title="Browse files (SFTP)"
              >
                🗀 files
              </button>
              <button
                onClick={openDocker}
                className="rounded-md px-1.5 py-0.5 text-xs text-mute hover:bg-edge hover:text-ink"
                title="Docker containers"
              >
                ◧ docker
              </button>
              <button
                onClick={openProcs}
                className="rounded-md px-1.5 py-0.5 text-xs text-mute hover:bg-edge hover:text-ink"
                title="Processes (pm2 + systemd)"
              >
                ⚙ procs
              </button>
              <button
                onClick={() => void refreshTmux()}
                className="rounded-md px-1.5 py-0.5 text-xs text-mute hover:bg-edge hover:text-ink"
                title="Refresh tmux sessions"
              >
                ↻ tmux
              </button>
            </div>

            {sessions.map((t) => (
              <button
                key={t.name}
                onClick={() => void attach(t.name)}
                className="mt-0.5 flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-xs hover:bg-edge"
                title={`Attach to ${t.name}`}
              >
                <span className={t.attached ? 'text-accent' : 'text-mute'}>▸</span>
                <span className="flex-1 truncate">{t.name}</span>
                <span className="text-mute">{t.windows}w</span>
              </button>
            ))}

            <form
              className="mt-1 flex gap-1 pr-1"
              onSubmit={(e) => {
                e.preventDefault()
                void createSession()
              }}
            >
              <input
                value={newSession}
                onChange={(e) => setNewSession(e.target.value)}
                placeholder="new session…"
                className="min-w-0 flex-1 rounded-md border border-edge bg-bg px-1.5 py-0.5 text-xs outline-none focus:border-accent"
              />
            </form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
