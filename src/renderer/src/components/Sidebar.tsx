import { useState } from 'react'
import { motion, AnimatePresence } from 'motion/react'
import { useStore } from './../store'
import ServerItem from './ServerItem'
import ChangePasswordModal from './ChangePasswordModal'
import SettingsModal from './SettingsModal'

export default function Sidebar(): React.JSX.Element {
  const { servers, reset } = useStore()
  const [changingPw, setChangingPw] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)

  const lock = async (): Promise<void> => {
    await window.api.vault.lock()
    reset()
  }

  return (
    <aside className="flex h-full w-full flex-col border-r border-edge bg-panel">
      <div className="flex items-center justify-between px-4 py-3">
        <span className="text-sm font-semibold tracking-tight">Servers</span>
        <div className="flex gap-1">
          <button
            onClick={() => setChangingPw(true)}
            title="Change master password"
            className="rounded-md px-2 py-1 text-sm text-mute hover:bg-edge hover:text-ink"
          >
            🔑
          </button>
          <button
            onClick={() => setSettingsOpen(true)}
            title="Settings"
            className="rounded-md px-2 py-1 text-sm text-mute hover:bg-edge hover:text-ink"
          >
            ⚙
          </button>
          <button
            onClick={() => void lock()}
            title="Lock vault"
            className="rounded-md px-2 py-1 text-sm text-mute hover:bg-edge hover:text-ink"
          >
            ⏻
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-4">
        {servers.length === 0 && (
          <div className="px-2 py-8 text-center text-sm text-mute">
            No servers yet.
            <br />
            Add one in Settings ⚙.
          </div>
        )}
        <AnimatePresence initial={false}>
          {servers.map((s) => (
            <motion.div
              key={s.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, height: 0 }}
            >
              <ServerItem server={s} />
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <AnimatePresence>
        {changingPw && <ChangePasswordModal onClose={() => setChangingPw(false)} />}
        {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} />}
      </AnimatePresence>
    </aside>
  )
}
