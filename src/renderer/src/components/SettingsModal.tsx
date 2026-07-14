import { useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'motion/react'
import { useStore } from '../store'
import {
  useSettings,
  UI_FONT_RANGE,
  TERM_FONT_RANGE,
  BG_OPACITY_RANGE,
  TERM_OPACITY_RANGE,
  type Theme,
  type Settings
} from '../settings'
import AddServerModal from './AddServerModal'
import type { ServerListItem } from '../../../shared/types'

type Section = 'appearance' | 'servers'

const rowClass = 'flex items-center justify-between gap-4 py-3'
const labelClass = 'text-sm'
const hintClass = 'text-xs text-mute'

function Segmented<T extends string>({
  value,
  options,
  onChange
}: {
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
}): React.JSX.Element {
  return (
    <div className="flex gap-1 rounded-lg border border-edge p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={`rounded-md px-3 py-1 text-xs ${
            value === o.value ? 'bg-accent-dim text-accent' : 'text-mute hover:text-ink'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

function Stepper({
  value,
  min,
  max,
  onChange
}: {
  value: number
  min: number
  max: number
  onChange: (v: number) => void
}): React.JSX.Element {
  const clamp = (v: number): number => Math.min(max, Math.max(min, v))
  return (
    <div className="flex items-center gap-1 rounded-lg border border-edge p-1">
      <button
        type="button"
        onClick={() => onChange(clamp(value - 1))}
        className="rounded-md px-2 py-0.5 text-sm text-mute hover:bg-edge hover:text-ink"
      >
        −
      </button>
      <span className="w-10 text-center text-sm tabular-nums">{value}px</span>
      <button
        type="button"
        onClick={() => onChange(clamp(value + 1))}
        className="rounded-md px-2 py-0.5 text-sm text-mute hover:bg-edge hover:text-ink"
      >
        +
      </button>
    </div>
  )
}

function Slider({
  value,
  min,
  max,
  onChange
}: {
  value: number
  min: number
  max: number
  onChange: (v: number) => void
}): React.JSX.Element {
  return (
    <div className="flex items-center gap-2">
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-36 accent-accent"
      />
      <span className="w-10 text-right text-sm tabular-nums">{value}%</span>
    </div>
  )
}

function Switch({
  on,
  onChange
}: {
  on: boolean
  onChange: (v: boolean) => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={() => onChange(!on)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
        on ? 'bg-accent' : 'bg-edge'
      }`}
    >
      <span
        className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${
          on ? 'left-[1.375rem]' : 'left-0.5'
        }`}
      />
    </button>
  )
}

function Appearance(): React.JSX.Element {
  const s = useSettings()
  const set = (patch: Partial<Settings>): void => s.update(patch)
  const [fonts, setFonts] = useState<string[]>([])

  useEffect(() => {
    void window.api.system.fonts().then(setFonts)
  }, [])

  const themeOpts = [
    { value: 'dark' as Theme, label: 'Dark' },
    { value: 'light' as Theme, label: 'Light' }
  ]

  return (
    <div className="divide-y divide-edge">
      <div className={rowClass}>
        <div>
          <div className={labelClass}>App theme</div>
          <div className={hintClass}>Colors of the app chrome.</div>
        </div>
        <Segmented value={s.theme} options={themeOpts} onChange={(v) => set({ theme: v })} />
      </div>

      <div className={rowClass}>
        <div>
          <div className={labelClass}>Terminal theme</div>
          <div className={hintClass}>Independent of the app theme.</div>
        </div>
        <Segmented
          value={s.terminalTheme}
          options={themeOpts}
          onChange={(v) => set({ terminalTheme: v })}
        />
      </div>

      <div className={rowClass}>
        <div>
          <div className={labelClass}>Terminal font</div>
          <div className={hintClass}>Installed monospace fonts work best.</div>
        </div>
        <select
          value={s.fontFamily}
          onChange={(e) => set({ fontFamily: e.target.value })}
          className="max-w-[14rem] rounded-lg border border-edge bg-bg px-2 py-1.5 text-sm outline-none focus:border-accent"
        >
          <option value="">Default (mono)</option>
          {fonts.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>
      </div>

      <div className={rowClass}>
        <div className={labelClass}>Terminal font size</div>
        <Stepper
          value={s.terminalFontSize}
          min={TERM_FONT_RANGE.min}
          max={TERM_FONT_RANGE.max}
          onChange={(v) => set({ terminalFontSize: v })}
        />
      </div>

      <div className={rowClass}>
        <div>
          <div className={labelClass}>UI font size</div>
          <div className={hintClass}>Scales the whole interface.</div>
        </div>
        <Stepper
          value={s.uiFontSize}
          min={UI_FONT_RANGE.min}
          max={UI_FONT_RANGE.max}
          onChange={(v) => set({ uiFontSize: v })}
        />
      </div>

      <div className={rowClass}>
        <div>
          <div className={labelClass}>Background opacity</div>
          <div className={hintClass}>Lower shows more of the blurred desktop behind.</div>
        </div>
        <Slider
          value={s.bgOpacity}
          min={BG_OPACITY_RANGE.min}
          max={BG_OPACITY_RANGE.max}
          onChange={(v) => set({ bgOpacity: v })}
        />
      </div>

      <div className={rowClass}>
        <div>
          <div className={labelClass}>Terminal opacity</div>
          <div className={hintClass}>Terminal background, over the app background.</div>
        </div>
        <Slider
          value={s.termOpacity}
          min={TERM_OPACITY_RANGE.min}
          max={TERM_OPACITY_RANGE.max}
          onChange={(v) => set({ termOpacity: v })}
        />
      </div>

      <div className={rowClass}>
        <div className={labelClass}>Fullscreen</div>
        <Switch on={s.fullscreen} onChange={(v) => set({ fullscreen: v })} />
      </div>
    </div>
  )
}

function Servers(): React.JSX.Element {
  const { servers: allServers, setServers } = useStore()
  // The built-in local machine entry is not stored in the vault and can't be edited
  const servers = allServers.filter((sv) => !sv.local)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<ServerListItem | null>(null)

  const remove = async (id: string): Promise<void> => {
    await window.api.servers.remove(id)
    setServers(await window.api.servers.list())
  }

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <span className={hintClass}>{servers.length} server(s)</span>
        <button
          onClick={() => setAdding(true)}
          className="rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-black"
        >
          + Add server
        </button>
      </div>

      {servers.length === 0 ? (
        <div className="py-10 text-center text-sm text-mute">No servers yet.</div>
      ) : (
        <div className="divide-y divide-edge">
          {servers.map((sv) => (
            <div key={sv.id} className="flex items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{sv.name}</div>
                <div className="truncate text-xs text-mute">
                  {sv.username ? `${sv.username}@` : ''}
                  {sv.host}
                  {sv.port ? `:${sv.port}` : ''} · {sv.authType}
                </div>
              </div>
              <button
                onClick={() => setEditing(sv)}
                className="rounded-md px-2 py-1 text-xs text-mute hover:bg-edge hover:text-ink"
              >
                Edit
              </button>
              <button
                onClick={() => void remove(sv.id)}
                className="rounded-md px-2 py-1 text-xs text-mute hover:text-danger"
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      )}

      <AnimatePresence>
        {adding && <AddServerModal onClose={() => setAdding(false)} />}
        {editing && (
          <AddServerModal key={editing.id} edit={editing} onClose={() => setEditing(null)} />
        )}
      </AnimatePresence>
    </div>
  )
}

export default function SettingsModal({ onClose }: { onClose: () => void }): React.JSX.Element {
  const [section, setSection] = useState<Section>('appearance')

  const nav = [
    { value: 'appearance' as Section, label: 'Appearance' },
    { value: 'servers' as Section, label: 'Servers' }
  ]

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.96, y: 8 }}
        animate={{ scale: 1, y: 0 }}
        exit={{ scale: 0.96, y: 8, opacity: 0 }}
        className="flex h-[32rem] max-h-[85vh] w-[44rem] max-w-[92vw] overflow-hidden rounded-2xl border border-edge bg-panel backdrop-blur-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex w-44 shrink-0 flex-col border-r border-edge p-3">
          <div className="px-2 pb-2 text-lg font-semibold">Settings</div>
          {nav.map((n) => (
            <button
              key={n.value}
              onClick={() => setSection(n.value)}
              className={`rounded-lg px-3 py-2 text-left text-sm ${
                section === n.value ? 'bg-accent-dim text-accent' : 'text-mute hover:bg-edge hover:text-ink'
              }`}
            >
              {n.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {section === 'appearance' ? <Appearance /> : <Servers />}
        </div>

        <button
          onClick={onClose}
          className="absolute right-4 top-4 rounded-md px-2 py-1 text-sm text-mute hover:text-ink"
          title="Close"
        >
          ✕
        </button>
      </motion.div>
    </motion.div>
  )
}
