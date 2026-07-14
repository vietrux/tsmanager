import { useState } from 'react'
import { motion } from 'motion/react'
import { useStore } from './../store'

export default function UnlockScreen(): React.JSX.Element {
  const { vaultExists, setVault } = useStore()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (): Promise<void> => {
    setError('')
    if (!password) return
    if (!vaultExists && password !== confirm) {
      setError('Passwords do not match')
      return
    }
    setBusy(true)
    try {
      if (vaultExists) {
        const ok = await window.api.vault.unlock(password)
        if (!ok) {
          setError('Wrong master password')
          return
        }
      } else {
        await window.api.vault.create(password)
      }
      setVault(true, true)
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
      exit={{ opacity: 0, scale: 1.02 }}
      className="flex h-full items-center justify-center"
    >
      <motion.form
        initial={{ y: 12, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.05 }}
        className="w-80 rounded-2xl border border-edge bg-panel p-8 backdrop-blur-xl"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <div className="mb-1 text-2xl font-semibold tracking-tight">Meowork</div>
        <div className="mb-6 text-sm text-mute">
          {vaultExists ? 'Enter your master password to unlock.' : 'Create a master password to secure your servers.'}
        </div>

        <input
          autoFocus
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Master password"
          className="mb-3 w-full rounded-lg border border-edge bg-bg px-3 py-2 text-sm outline-none focus:border-accent"
        />
        {!vaultExists && (
          <input
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="Confirm password"
            className="mb-3 w-full rounded-lg border border-edge bg-bg px-3 py-2 text-sm outline-none focus:border-accent"
          />
        )}

        {error && <div className="mb-3 text-sm text-danger">{error}</div>}

        <motion.button
          whileTap={{ scale: 0.98 }}
          type="submit"
          disabled={busy || !password}
          className="w-full rounded-lg bg-accent px-3 py-2 text-sm font-medium text-black disabled:opacity-40"
        >
          {busy ? 'Working…' : vaultExists ? 'Unlock' : 'Create vault'}
        </motion.button>
      </motion.form>
    </motion.div>
  )
}
