import { useEffect, useState } from 'react'
import type { ReadResult } from '../../../shared/types'

const IMG = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif'])
const VIDEO = new Set(['mp4', 'm4v', 'webm', 'mkv', 'mov'])
const AUDIO = new Set(['mp3', 'wav', 'ogg', 'flac', 'm4a'])

type Kind = 'image' | 'video' | 'audio' | 'pdf' | 'text'

function kindOf(path: string): Kind {
  const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
  if (IMG.has(ext)) return 'image'
  if (VIDEO.has(ext)) return 'video'
  if (AUDIO.has(ext)) return 'audio'
  if (ext === 'pdf') return 'pdf'
  return 'text'
}

function mfsUrl(serverId: string, path: string): string {
  return `mfs://${serverId}${path.split('/').map(encodeURIComponent).join('/')}`
}

export default function FileView({
  serverId,
  path,
  visible
}: {
  serverId: string
  path: string
  visible: boolean
}): React.JSX.Element {
  const kind = kindOf(path)
  const [file, setFile] = useState<ReadResult | null>(null)
  const [text, setText] = useState('')
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [savedFlash, setSavedFlash] = useState(false)

  useEffect(() => {
    if (kind !== 'text') return
    window.api.fs
      .read(serverId, path)
      .then((r) => {
        setFile(r)
        setText(r.content ?? '')
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)))
  }, [serverId, path, kind])

  const save = async (): Promise<void> => {
    if (!dirty || saving || !file || file.binary || file.truncated) return
    setSaving(true)
    setError('')
    try {
      await window.api.fs.write(serverId, path, text)
      setDirty(false)
      setSavedFlash(true)
      setTimeout(() => setSavedFlash(false), 1500)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  const download = (): void => {
    void window.api.fs.download(serverId, path)
  }

  const url = mfsUrl(serverId, path)

  return (
    <div className={`absolute inset-0 flex flex-col overflow-hidden ${visible ? '' : 'invisible'}`}>
      <div className="flex items-center gap-2 border-b border-edge px-4 py-2">
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-mute">{path}</span>
        {kind === 'text' && file && !file.binary && !file.truncated && (
          <button
            onClick={() => void save()}
            disabled={!dirty || saving}
            className={`rounded-md px-2.5 py-1 text-xs ${
              dirty
                ? 'bg-accent-dim text-accent hover:brightness-125'
                : 'text-mute'
            } disabled:opacity-40`}
          >
            {saving ? 'saving…' : savedFlash ? 'saved ✓' : dirty ? 'save (Ctrl+S)' : 'saved'}
          </button>
        )}
        <button
          onClick={download}
          className="rounded-md px-2 py-1 text-xs text-mute hover:bg-edge hover:text-ink"
          title="Download"
        >
          ⬇ download
        </button>
      </div>

      {error && <div className="px-4 py-2 text-sm text-danger">{error}</div>}

      <div className="min-h-0 flex-1">
        {kind === 'image' && (
          <div className="flex h-full items-center justify-center overflow-auto p-4">
            <img src={url} alt={path} className="max-h-full max-w-full object-contain" />
          </div>
        )}
        {kind === 'video' && (
          <div className="flex h-full items-center justify-center bg-black">
            <video src={url} controls autoPlay className="max-h-full max-w-full" />
          </div>
        )}
        {kind === 'audio' && (
          <div className="flex h-full items-center justify-center">
            <audio src={url} controls autoPlay />
          </div>
        )}
        {kind === 'pdf' && <iframe src={url} title={path} className="h-full w-full border-0" />}
        {kind === 'text' && (
          <>
            {file?.binary && (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-mute">
                <span>Binary file ({Math.round(file.size / 1024)} KB) — no preview.</span>
                <button onClick={download} className="rounded-md bg-accent-dim px-3 py-1.5 text-xs text-accent">
                  Download instead
                </button>
              </div>
            )}
            {file && !file.binary && (
              <div className="flex h-full flex-col">
                {file.truncated && (
                  <div className="border-b border-edge px-4 py-1.5 text-xs text-danger">
                    File is larger than 2 MB — showing the beginning only, editing disabled.
                  </div>
                )}
                <textarea
                  value={text}
                  readOnly={file.truncated}
                  spellCheck={false}
                  onChange={(e) => {
                    setText(e.target.value)
                    setDirty(true)
                  }}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === 's') {
                      e.preventDefault()
                      void save()
                    }
                  }}
                  className="h-full w-full flex-1 resize-none select-text bg-bg p-4 font-mono text-[13px] leading-relaxed outline-none"
                />
              </div>
            )}
            {!file && !error && (
              <div className="flex h-full items-center justify-center text-sm text-mute">Loading…</div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
