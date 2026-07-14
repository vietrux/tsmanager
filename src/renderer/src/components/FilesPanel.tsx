import { useCallback, useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { useStore } from './../store'
import type { FileEntry } from '../../../shared/types'

function humanSize(n: number): string {
  if (n < 1024) return `${n} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let v = n / 1024
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`
}

function joinPosix(dir: string, name: string): string {
  return dir === '/' ? `/${name}` : `${dir}/${name}`
}

function parentOf(path: string): string {
  if (path === '/') return '/'
  const i = path.lastIndexOf('/')
  return i <= 0 ? '/' : path.slice(0, i)
}

export default function FilesPanel({
  serverId,
  serverName,
  visible
}: {
  serverId: string
  serverName: string
  visible: boolean
}): React.JSX.Element {
  const addTab = useStore((s) => s.addTab)
  const [path, setPath] = useState<string | null>(null)
  const [pathInput, setPathInput] = useState('')
  const [entries, setEntries] = useState<FileEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [downloaded, setDownloaded] = useState('')

  const navigate = useCallback(
    async (target: string): Promise<void> => {
      setLoading(true)
      setError('')
      try {
        const list = await window.api.fs.list(serverId, target)
        list.sort((a, b) => {
          const aDir = a.type === 'dir' || a.targetDir
          const bDir = b.type === 'dir' || b.targetDir
          if (aDir !== bDir) return aDir ? -1 : 1
          return a.name.localeCompare(b.name)
        })
        setEntries(list)
        setPath(target)
        setPathInput(target)
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      } finally {
        setLoading(false)
      }
    },
    [serverId]
  )

  useEffect(() => {
    void window.api.fs
      .home(serverId)
      .then(navigate)
      .catch((e) => {
        setError(e instanceof Error ? e.message : String(e))
        setLoading(false)
      })
  }, [serverId, navigate])

  const openEntry = (entry: FileEntry): void => {
    if (!path) return
    const full = joinPosix(path, entry.name)
    if (entry.type === 'dir' || entry.targetDir) {
      void navigate(full)
    } else {
      addTab({
        kind: 'file',
        id: `file-${serverId}:${full}`,
        serverId,
        path: full,
        title: `${serverName} · ${entry.name}`
      })
    }
  }

  const download = async (entry: FileEntry): Promise<void> => {
    if (!path) return
    const saved = await window.api.fs.download(serverId, joinPosix(path, entry.name))
    if (saved) {
      setDownloaded(entry.name)
      setTimeout(() => setDownloaded(''), 2000)
    }
  }

  return (
    <div className={`absolute inset-0 flex flex-col overflow-hidden ${visible ? '' : 'invisible'}`}>
      <div className="flex items-center gap-2 border-b border-edge px-4 py-2.5">
        <button
          onClick={() => path && void navigate(parentOf(path))}
          disabled={!path || path === '/'}
          className="rounded-md px-2 py-1 text-xs text-mute hover:bg-edge hover:text-ink disabled:opacity-30"
          title="Parent directory"
        >
          ↑
        </button>
        <form
          className="min-w-0 flex-1"
          onSubmit={(e) => {
            e.preventDefault()
            void navigate(pathInput.trim() || '/')
          }}
        >
          <input
            value={pathInput}
            onChange={(e) => setPathInput(e.target.value)}
            spellCheck={false}
            className="w-full rounded-md border border-edge bg-bg px-2.5 py-1 font-mono text-xs outline-none focus:border-accent"
          />
        </form>
        <button
          onClick={() => path && void navigate(path)}
          disabled={loading}
          className="rounded-md px-2 py-1 text-xs text-mute hover:bg-edge hover:text-ink disabled:opacity-40"
        >
          {loading ? '…' : '↻'}
        </button>
        <button
          onClick={() => void window.api.fs.home(serverId).then(navigate)}
          className="rounded-md px-2 py-1 text-xs text-mute hover:bg-edge hover:text-ink"
          title="Home directory"
        >
          ~
        </button>
      </div>

      {error && <div className="px-4 py-3 text-sm text-danger">{error}</div>}
      {downloaded && (
        <div className="px-4 py-2 text-xs text-accent">Downloaded {downloaded}</div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-1">
        {entries.map((e) => {
          const isDir = e.type === 'dir' || e.targetDir
          return (
            <motion.div
              key={e.name}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="group flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-edge/40"
              onClick={() => openEntry(e)}
            >
              <span className="w-5 text-center">
                {isDir ? '📁' : e.type === 'symlink' ? '🔗' : '📄'}
              </span>
              <span className="min-w-0 flex-1 truncate">
                {e.name}
                {e.type === 'symlink' && <span className="ml-1 text-xs text-mute">→</span>}
              </span>
              <span className="w-20 text-right text-xs text-mute">
                {isDir ? '' : humanSize(e.size)}
              </span>
              <span className="hidden w-36 text-right text-xs text-mute sm:block">
                {new Date(e.mtime).toLocaleString()}
              </span>
              {!isDir && (
                <button
                  onClick={(ev) => {
                    ev.stopPropagation()
                    void download(e)
                  }}
                  className="rounded px-1.5 text-xs text-mute opacity-0 hover:text-accent group-hover:opacity-100"
                  title="Download"
                >
                  ⬇
                </button>
              )}
            </motion.div>
          )
        })}
        {!loading && !error && entries.length === 0 && (
          <div className="py-8 text-center text-sm text-mute">Empty directory.</div>
        )}
      </div>
    </div>
  )
}
