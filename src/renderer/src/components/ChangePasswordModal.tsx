import { useState } from 'react'
import { motion } from 'motion/react'

const field =
  'w-full rounded-lg border border-edge bg-bg px-3 py-2 text-sm outline-none focus:border-accent'
const label = 'mb-1 block text-xs text-mute'

export default function ChangePasswordModal({
  onClose
}: {
  onClose: () => void
}): React.JSX.Element {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  const submit = async (): Promise<void> => {
    setError('')
    if (!current || !next) return
    if (next !== confirm) {
      setError('New passwords do not match')
      return
    }
    if (next === current) {
      setError('New password must be different')
      return
    }
    setBusy(true)
    try {
      const ok = await window.api.vault.changePassword(current, next)
      if (!ok) {
        setError('Current password is wrong')
        return
      }
      setDone(true)
      setTimeout(onClose, 1200)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm"
      onClick={onClose}
    >
      <motion.form
        initial={{ scale: 0.96, y: 8 }}
        animate={{ scale: 1, y: 0 }}
        exit={{ scale: 0.96, y: 8, opacity: 0 }}
        className="w-80 rounded-2xl border border-edge bg-panel p-6 backdrop-blur-xl"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <div className="mb-1 text-lg font-semibold">Change master password</div>
        <div className="mb-4 text-xs text-mute">
          Re-encrypts your vault with the new password. Servers stay intact.
        </div>

        {done ? (
          <div className="py-4 text-center text-sm text-accent">Password changed ✓</div>
        ) : (
          <>
            <div className="mb-3">
              <label className={label}>Current password</label>
              <input
                autoFocus
                type="password"
                className={field}
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
              />
            </div>
            <div className="mb-3">
              <label className={label}>New password</label>
              <input
                type="password"
                className={field}
                value={next}
                onChange={(e) => setNext(e.target.value)}
              />
            </div>
            <div className="mb-4">
              <label className={label}>Confirm new password</label>
              <input
                type="password"
                className={field}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </div>

            {error && <div className="mb-3 text-sm text-danger">{error}</div>}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg px-3 py-2 text-sm text-mute hover:text-ink"
              >
                Cancel
              </button>
              <motion.button
                whileTap={{ scale: 0.98 }}
                type="submit"
                disabled={busy || !current || !next}
                className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-black disabled:opacity-40"
              >
                {busy ? 'Working…' : 'Change'}
              </motion.button>
            </div>
          </>
        )}
      </motion.form>
    </motion.div>
  )
}
