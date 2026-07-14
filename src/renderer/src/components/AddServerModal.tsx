import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'motion/react'
import { useStore } from './../store'
import type { AuthConfig, ServerListItem } from '../../../shared/types'

const field =
  'w-full rounded-lg border border-edge bg-bg px-3 py-2 text-sm outline-none focus:border-accent'
const label = 'mb-1 block text-xs text-mute'

export default function AddServerModal({
  onClose,
  edit
}: {
  onClose: () => void
  /** When set, the modal edits this server instead of adding a new one. */
  edit?: ServerListItem
}): React.JSX.Element {
  const setServers = useStore((s) => s.setServers)
  const [configHosts, setConfigHosts] = useState<string[]>([])
  const [resolved, setResolved] = useState<Record<string, string[]>>({})
  const [name, setName] = useState(edit?.name ?? '')
  const [host, setHost] = useState(edit?.host ?? '')
  const [port, setPort] = useState(edit?.port ? String(edit.port) : '')
  const [username, setUsername] = useState(edit?.username ?? '')
  const [authType, setAuthType] = useState<AuthConfig['type']>(edit?.authType ?? 'auto')
  const [password, setPassword] = useState('')
  const [keyPath, setKeyPath] = useState(edit?.keyPath ?? '')
  const [passphrase, setPassphrase] = useState('')
  const [proxyCommand, setProxyCommand] = useState(edit?.proxyCommand ?? '')
  const [extraOptions, setExtraOptions] = useState(
    edit?.options ? Object.entries(edit.options).map(([k, v]) => `${k} ${v}`).join('\n') : ''
  )
  // In edit mode, credentials are kept unless the auth section is touched
  const [authDirty, setAuthDirty] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    void window.api.sshconfig.hosts().then(setConfigHosts)
  }, [])

  // Live preview of what ~/.ssh/config would contribute for this host
  useEffect(() => {
    if (!host.trim()) {
      setResolved({})
      return
    }
    const t = setTimeout(() => {
      void window.api.sshconfig.resolve(host.trim()).then(setResolved)
    }, 250)
    return () => clearTimeout(t)
  }, [host])

  const r = (k: string): string | undefined => resolved[k]?.[0]
  const fromConfig: string[] = []
  if (r('hostname')) fromConfig.push(`host ${r('hostname')}`)
  if (r('user')) fromConfig.push(`user ${r('user')}`)
  if (r('port')) fromConfig.push(`port ${r('port')}`)
  if (resolved['identityfile']?.length) fromConfig.push(`key ${resolved['identityfile'][0]}`)
  if (resolved['proxycommand']) fromConfig.push('proxycommand ✓')

  const submit = async (): Promise<void> => {
    setError('')
    if (!host.trim()) {
      setError('Host is required')
      return
    }
    const auth: AuthConfig =
      authType === 'password'
        ? { type: 'password', password }
        : authType === 'key'
          ? { type: 'key', keyPath, passphrase: passphrase || undefined }
          : authType === 'agent'
            ? { type: 'agent' }
            : { type: 'auto' }

    const options: Record<string, string> = {}
    for (const line of extraOptions.split('\n')) {
      const m = line.trim().match(/^(\S+?)(?:[=\s]\s*)(.+)$/)
      if (m) options[m[1]] = m[2]
    }

    const common = {
      name: name.trim() || host.trim(),
      host: host.trim(),
      port: port.trim() ? Number(port) : undefined,
      username: username.trim() || undefined,
      proxyCommand: proxyCommand.trim() || undefined,
      options: Object.keys(options).length ? options : undefined
    }

    try {
      if (edit) {
        await window.api.servers.update({
          id: edit.id,
          ...common,
          auth: authDirty ? auth : undefined
        })
      } else {
        await window.api.servers.add({ ...common, auth })
      }
      setServers(await window.api.servers.list())
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  // Portal to <body>: the settings card's backdrop-filter turns it into the
  // containing block for fixed descendants, which would clip this popup.
  return createPortal(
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
        className="max-h-[85vh] w-[28rem] overflow-y-auto rounded-2xl border border-edge bg-panel p-6 backdrop-blur-xl"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <div className="mb-4 text-lg font-semibold">{edit ? 'Edit server' : 'Add server'}</div>

        <div className="mb-3">
          <label className={label}>Host — hostname, IP, or a Host alias from ~/.ssh/config</label>
          <input
            autoFocus
            className={field}
            value={host}
            onChange={(e) => setHost(e.target.value)}
            placeholder="dev2hack"
            list="ssh-config-hosts"
          />
          <datalist id="ssh-config-hosts">
            {configHosts.map((h) => (
              <option key={h} value={h} />
            ))}
          </datalist>
          {fromConfig.length > 0 && (
            <div className="mt-1 text-xs text-accent">
              from ssh config: {fromConfig.join(' · ')}
            </div>
          )}
        </div>

        <div className="mb-3">
          <label className={label}>Name (optional)</label>
          <input className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder={host || 'my-vps'} />
        </div>

        <div className="mb-3 flex gap-2">
          <div className="flex-1">
            <label className={label}>Username (optional)</label>
            <input
              className={field}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={r('user') ?? 'from config / local user'}
            />
          </div>
          <div className="w-28">
            <label className={label}>Port (optional)</label>
            <input className={field} value={port} onChange={(e) => setPort(e.target.value)} placeholder={r('port') ?? '22'} />
          </div>
        </div>

        <div className="mb-3">
          <label className={label}>Authentication</label>
          <div className="flex gap-1 rounded-lg border border-edge p-1">
            {(['auto', 'password', 'key', 'agent'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setAuthType(t)
                  setAuthDirty(true)
                }}
                className={`flex-1 rounded-md px-2 py-1 text-xs capitalize ${
                  authType === t ? 'bg-accent-dim text-accent' : 'text-mute hover:text-ink'
                }`}
              >
                {t === 'agent' ? 'SSH agent' : t}
              </button>
            ))}
          </div>
          {authType === 'auto' && (
            <div className="mt-1 text-xs text-mute">
              Uses IdentityFile from ssh config, default keys (~/.ssh/id_ed25519 …) and the SSH
              agent.
            </div>
          )}
          {edit && !authDirty && (
            <div className="mt-1 text-xs text-mute">
              Stored credentials are kept — change something here to replace them.
            </div>
          )}
        </div>

        {authType === 'password' && (
          <div className="mb-3">
            <label className={label}>Password</label>
            <input
              type="password"
              className={field}
              value={password}
              placeholder={edit?.authType === 'password' && !authDirty ? '(unchanged)' : ''}
              onChange={(e) => {
                setPassword(e.target.value)
                setAuthDirty(true)
              }}
            />
          </div>
        )}
        {authType === 'key' && (
          <>
            <div className="mb-3">
              <label className={label}>Private key path</label>
              <input
                className={field}
                value={keyPath}
                onChange={(e) => {
                  setKeyPath(e.target.value)
                  setAuthDirty(true)
                }}
                placeholder="~/.ssh/id_ed25519"
              />
            </div>
            <div className="mb-3">
              <label className={label}>Passphrase (optional)</label>
              <input
                type="password"
                className={field}
                value={passphrase}
                placeholder={edit?.authType === 'key' && !authDirty ? '(unchanged)' : ''}
                onChange={(e) => {
                  setPassphrase(e.target.value)
                  setAuthDirty(true)
                }}
              />
            </div>
          </>
        )}

        <div className="mb-3">
          <label className={label}>ProxyCommand (optional, %h %p %r)</label>
          <input
            className={field}
            value={proxyCommand}
            onChange={(e) => setProxyCommand(e.target.value)}
            placeholder={resolved['proxycommand']?.join(' ') ?? 'cloudflared access ssh --hostname %h'}
          />
        </div>

        <div className="mb-4">
          <label className={label}>
            Extra SSH options (one per line — ServerAliveInterval, ConnectTimeout, Compression,
            Ciphers, MACs, KexAlgorithms, HostKeyAlgorithms, IdentityAgent …)
          </label>
          <textarea
            className={`${field} h-16 resize-y font-mono text-xs`}
            value={extraOptions}
            onChange={(e) => setExtraOptions(e.target.value)}
            spellCheck={false}
            placeholder={'ServerAliveInterval 30\nConnectTimeout 10'}
          />
        </div>

        {error && <div className="mb-3 text-sm text-danger">{error}</div>}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg px-3 py-2 text-sm text-mute hover:text-ink">
            Cancel
          </button>
          <motion.button
            whileTap={{ scale: 0.98 }}
            type="submit"
            className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-black"
          >
            Save
          </motion.button>
        </div>
      </motion.form>
    </motion.div>,
    document.body
  )
}
