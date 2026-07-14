import { useCallback, useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'motion/react'
import { useStore } from './../store'
import type { DockerContainer } from '../../../shared/types'

const STATE_DOT: Record<string, string> = {
  running: 'bg-accent',
  restarting: 'bg-yellow-400 animate-pulse',
  paused: 'bg-yellow-400',
  exited: 'bg-zinc-600',
  created: 'bg-zinc-600',
  dead: 'bg-danger'
}

export default function DockerPanel({
  serverId,
  serverName,
  visible
}: {
  serverId: string
  serverName: string
  visible: boolean
}): React.JSX.Element {
  const addTab = useStore((s) => s.addTab)
  const [containers, setContainers] = useState<DockerContainer[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null)

  const refresh = useCallback(async (): Promise<void> => {
    setLoading(true)
    setError('')
    try {
      setContainers(await window.api.docker.list(serverId))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [serverId])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const act = async (c: DockerContainer, action: 'start' | 'stop' | 'restart'): Promise<void> => {
    setBusy(c.id)
    setError('')
    try {
      await window.api.docker.action(serverId, c.id, action)
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  const remove = async (c: DockerContainer): Promise<void> => {
    setBusy(c.id)
    setConfirmRemove(null)
    setError('')
    try {
      await window.api.docker.remove(serverId, c.id)
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  const openLogs = async (c: DockerContainer): Promise<void> => {
    const termId = await window.api.term.open(serverId, {
      command: `docker logs -f --tail 500 ${c.id}`,
      cols: 80,
      rows: 24
    })
    addTab({ kind: 'term', id: termId, termId, serverId, title: `${c.name} · logs` })
  }

  const openShell = async (c: DockerContainer): Promise<void> => {
    const termId = await window.api.term.open(serverId, {
      command: `docker exec -it ${c.id} sh -c 'command -v bash >/dev/null && exec bash || exec sh'`,
      cols: 80,
      rows: 24
    })
    addTab({ kind: 'term', id: termId, termId, serverId, title: `${c.name} · sh` })
  }

  const btn =
    'rounded-md px-2 py-0.5 text-xs text-mute hover:bg-edge hover:text-ink disabled:opacity-30'

  return (
    <div className={`absolute inset-0 flex flex-col overflow-hidden ${visible ? '' : 'invisible'}`}>
      <div className="flex items-center gap-3 border-b border-edge px-4 py-2.5">
        <span className="text-sm font-medium">Containers · {serverName}</span>
        <button
          onClick={() => void refresh()}
          disabled={loading}
          className="rounded-md px-2 py-1 text-xs text-mute hover:bg-edge hover:text-ink disabled:opacity-40"
        >
          {loading ? '…' : '↻ refresh'}
        </button>
        <div className="flex-1" />
        <span className="text-xs text-mute">
          {containers.filter((c) => c.state === 'running').length}/{containers.length} running
        </span>
      </div>

      {error && <div className="select-text px-4 py-3 text-sm text-danger">{error}</div>}

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
        <AnimatePresence initial={false}>
          {containers.map((c) => (
            <motion.div
              key={c.id}
              layout
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, height: 0 }}
              className="mb-1.5 rounded-lg border border-edge/60 bg-panel px-3 py-2"
            >
              <div className="flex items-center gap-2.5">
                <span className={`h-2 w-2 shrink-0 rounded-full ${STATE_DOT[c.state] ?? 'bg-zinc-600'}`} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className="truncate text-sm font-medium">{c.name}</span>
                    <span className="truncate text-xs text-mute">{c.image}</span>
                  </div>
                  <div className="text-xs text-mute">
                    {c.status}
                    <span className="ml-2 font-mono text-[10px]">{c.id}</span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {c.state === 'running' ? (
                    <>
                      <button className={btn} disabled={busy === c.id} onClick={() => void openLogs(c)}>
                        logs
                      </button>
                      <button className={btn} disabled={busy === c.id} onClick={() => void openShell(c)}>
                        shell
                      </button>
                      <button className={btn} disabled={busy === c.id} onClick={() => void act(c, 'restart')}>
                        restart
                      </button>
                      <button
                        className={`${btn} hover:text-danger`}
                        disabled={busy === c.id}
                        onClick={() => void act(c, 'stop')}
                      >
                        stop
                      </button>
                    </>
                  ) : (
                    <>
                      <button className={btn} disabled={busy === c.id} onClick={() => void openLogs(c)}>
                        logs
                      </button>
                      <button
                        className={`${btn} text-accent`}
                        disabled={busy === c.id}
                        onClick={() => void act(c, 'start')}
                      >
                        start
                      </button>
                      {confirmRemove === c.id ? (
                        <button
                          className="rounded-md bg-danger/20 px-2 py-0.5 text-xs text-danger"
                          onClick={() => void remove(c)}
                        >
                          confirm remove?
                        </button>
                      ) : (
                        <button
                          className={`${btn} hover:text-danger`}
                          disabled={busy === c.id}
                          onClick={() => setConfirmRemove(c.id)}
                        >
                          remove
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              {c.ports.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1 pl-4">
                  {c.ports.map((p, i) => (
                    <span
                      key={i}
                      className="rounded-md bg-edge/50 px-1.5 py-0.5 font-mono text-[11px] text-mute"
                    >
                      {p.public ? `${p.public}→` : ''}
                      {p.private}/{p.type}
                    </span>
                  ))}
                </div>
              )}
            </motion.div>
          ))}
        </AnimatePresence>

        {!loading && !error && containers.length === 0 && (
          <div className="py-8 text-center text-sm text-mute">No containers.</div>
        )}
      </div>
    </div>
  )
}
