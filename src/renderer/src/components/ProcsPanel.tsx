import { useCallback, useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'motion/react'
import { useStore } from './../store'
import type { Pm2Process, SystemdUnit, SystemdScope } from '../../../shared/types'

type Mode = 'pm2' | 'system' | 'user'

function humanMem(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  const mb = bytes / (1024 * 1024)
  return mb < 1024 ? `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB` : `${(mb / 1024).toFixed(1)} GB`
}

function humanUptime(since: number): string {
  if (!since) return '—'
  const s = Math.max(0, Math.floor((Date.now() - since) / 1000))
  if (s < 90) return `${s}s`
  if (s < 5400) return `${Math.round(s / 60)}m`
  if (s < 129600) return `${Math.round(s / 3600)}h`
  return `${Math.round(s / 86400)}d`
}

const PM2_DOT: Record<string, string> = {
  online: 'bg-accent',
  launching: 'bg-yellow-400 animate-pulse',
  stopped: 'bg-zinc-600',
  errored: 'bg-danger'
}

export default function ProcsPanel({
  serverId,
  visible
}: {
  serverId: string
  visible: boolean
}): React.JSX.Element {
  const addTab = useStore((s) => s.addTab)
  const [mode, setMode] = useState<Mode>('pm2')
  const [pm2, setPm2] = useState<Pm2Process[]>([])
  const [units, setUnits] = useState<SystemdUnit[]>([])
  const [filter, setFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null)

  const refresh = useCallback(
    async (m: Mode): Promise<void> => {
      setLoading(true)
      setError('')
      try {
        if (m === 'pm2') {
          setPm2(await window.api.procs.pm2List(serverId))
        } else {
          setUnits(await window.api.procs.systemdList(serverId, m))
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      } finally {
        setLoading(false)
      }
    },
    [serverId]
  )

  useEffect(() => {
    void refresh(mode)
  }, [refresh, mode])

  const pm2Act = async (p: Pm2Process, action: 'start' | 'stop' | 'restart' | 'delete'): Promise<void> => {
    setBusy(`pm2-${p.id}`)
    setConfirmDelete(null)
    setError('')
    try {
      await window.api.procs.pm2Action(serverId, p.id, action)
      await refresh('pm2')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  const sdAct = async (u: SystemdUnit, action: 'start' | 'stop' | 'restart'): Promise<void> => {
    const scope = mode as SystemdScope
    setBusy(u.unit)
    setError('')
    try {
      await window.api.procs.systemdAction(serverId, scope, u.unit, action)
      await refresh(mode)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  const pm2Logs = async (p: Pm2Process): Promise<void> => {
    const termId = await window.api.term.open(serverId, {
      command: `pm2 logs ${p.id} --lines 200`,
      cols: 80,
      rows: 24
    })
    addTab({ kind: 'term', id: termId, termId, serverId, title: `${p.name} · logs` })
  }

  const sdLogs = async (u: SystemdUnit): Promise<void> => {
    const cmd =
      mode === 'user'
        ? `XDG_RUNTIME_DIR=/run/user/$(id -u) journalctl --user -u '${u.unit}' -n 200 -f`
        : `journalctl -u '${u.unit}' -n 200 -f`
    const termId = await window.api.term.open(serverId, { command: cmd, cols: 80, rows: 24 })
    addTab({ kind: 'term', id: termId, termId, serverId, title: `${u.unit} · journal` })
  }

  const shownUnits = filter
    ? units.filter(
        (u) =>
          u.unit.toLowerCase().includes(filter.toLowerCase()) ||
          u.description.toLowerCase().includes(filter.toLowerCase())
      )
    : units

  const btn =
    'rounded-md px-2 py-0.5 text-xs text-mute hover:bg-edge hover:text-ink disabled:opacity-30'

  return (
    <div className={`absolute inset-0 flex flex-col overflow-hidden ${visible ? '' : 'invisible'}`}>
      <div className="flex items-center gap-3 border-b border-edge px-4 py-2.5">
        <div className="flex gap-1 rounded-lg border border-edge p-0.5">
          {(['pm2', 'system', 'user'] as const).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              className={`rounded-md px-2.5 py-1 text-xs ${
                mode === m ? 'bg-accent-dim text-accent' : 'text-mute hover:text-ink'
              }`}
            >
              {m === 'pm2' ? 'pm2' : `systemd ${m}`}
            </button>
          ))}
        </div>
        <button
          onClick={() => void refresh(mode)}
          disabled={loading}
          className="rounded-md px-2 py-1 text-xs text-mute hover:bg-edge hover:text-ink disabled:opacity-40"
        >
          {loading ? '…' : '↻'}
        </button>
        <div className="flex-1" />
        {mode !== 'pm2' && (
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="filter…"
            className="w-44 rounded-md border border-edge bg-bg px-2 py-1 text-xs outline-none focus:border-accent"
          />
        )}
      </div>

      {error && <div className="select-text px-4 py-3 text-sm text-danger">{error}</div>}

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
        {mode === 'pm2' ? (
          <>
            <AnimatePresence initial={false}>
              {pm2.map((p) => (
                <motion.div
                  key={p.id}
                  layout
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, height: 0 }}
                  className="mb-1.5 flex items-center gap-2.5 rounded-lg border border-edge/60 bg-panel px-3 py-2"
                >
                  <span className={`h-2 w-2 shrink-0 rounded-full ${PM2_DOT[p.status] ?? 'bg-zinc-600'}`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span className="truncate text-sm font-medium">{p.name}</span>
                      <span className="font-mono text-[10px] text-mute">#{p.id}</span>
                    </div>
                    <div className="text-xs text-mute">
                      {p.status} · cpu {p.cpu}% · {humanMem(p.memory)} · up{' '}
                      {p.status === 'online' ? humanUptime(p.uptime) : '—'} · ↻ {p.restarts}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button className={btn} disabled={busy === `pm2-${p.id}`} onClick={() => void pm2Logs(p)}>
                      logs
                    </button>
                    {p.status === 'online' ? (
                      <>
                        <button className={btn} disabled={busy === `pm2-${p.id}`} onClick={() => void pm2Act(p, 'restart')}>
                          restart
                        </button>
                        <button
                          className={`${btn} hover:text-danger`}
                          disabled={busy === `pm2-${p.id}`}
                          onClick={() => void pm2Act(p, 'stop')}
                        >
                          stop
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          className={`${btn} text-accent`}
                          disabled={busy === `pm2-${p.id}`}
                          onClick={() => void pm2Act(p, 'start')}
                        >
                          start
                        </button>
                        {confirmDelete === p.id ? (
                          <button
                            className="rounded-md bg-danger/20 px-2 py-0.5 text-xs text-danger"
                            onClick={() => void pm2Act(p, 'delete')}
                          >
                            confirm delete?
                          </button>
                        ) : (
                          <button
                            className={`${btn} hover:text-danger`}
                            disabled={busy === `pm2-${p.id}`}
                            onClick={() => setConfirmDelete(p.id)}
                          >
                            delete
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
            {!loading && !error && pm2.length === 0 && (
              <div className="py-8 text-center text-sm text-mute">No pm2 processes.</div>
            )}
          </>
        ) : (
          <>
            {shownUnits.map((u) => (
              <div
                key={u.unit}
                className="group flex items-center gap-2.5 rounded-md px-2 py-1 text-sm hover:bg-edge/30"
              >
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    u.active === 'active'
                      ? 'bg-accent'
                      : u.active === 'failed'
                        ? 'bg-danger'
                        : 'bg-zinc-600'
                  }`}
                />
                <span className="w-64 shrink-0 truncate font-mono text-xs">{u.unit}</span>
                <span className="w-16 shrink-0 text-xs text-mute">{u.sub}</span>
                <span className="min-w-0 flex-1 truncate text-xs text-mute">{u.description}</span>
                <div className="flex shrink-0 items-center gap-1 opacity-0 group-hover:opacity-100">
                  <button className={btn} disabled={busy === u.unit} onClick={() => void sdLogs(u)}>
                    logs
                  </button>
                  {u.active === 'active' ? (
                    <>
                      <button className={btn} disabled={busy === u.unit} onClick={() => void sdAct(u, 'restart')}>
                        restart
                      </button>
                      <button
                        className={`${btn} hover:text-danger`}
                        disabled={busy === u.unit}
                        onClick={() => void sdAct(u, 'stop')}
                      >
                        stop
                      </button>
                    </>
                  ) : (
                    <button
                      className={`${btn} text-accent`}
                      disabled={busy === u.unit}
                      onClick={() => void sdAct(u, 'start')}
                    >
                      start
                    </button>
                  )}
                </div>
              </div>
            ))}
            {!loading && !error && shownUnits.length === 0 && (
              <div className="py-8 text-center text-sm text-mute">
                {units.length ? 'Nothing matches the filter.' : 'No services found.'}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
