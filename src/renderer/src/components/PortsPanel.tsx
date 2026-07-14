import { useCallback, useEffect, useState } from 'react'
import { motion } from 'motion/react'
import type { PortInfo, BrowserInfo } from '../../../shared/types'

export default function PortsPanel({
  serverId,
  visible
}: {
  serverId: string
  visible: boolean
}): React.JSX.Element {
  const [ports, setPorts] = useState<PortInfo[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [proxyPort, setProxyPort] = useState<number | null>(null)
  const [copied, setCopied] = useState('')
  const [browsers, setBrowsers] = useState<BrowserInfo[]>([])
  const [chosenBin, setChosenBin] = useState(() => localStorage.getItem('meowork.browser') ?? '')

  useEffect(() => {
    void window.api.system.browsers().then((list) => {
      setBrowsers(list)
      // Default to the saved choice if still present, else the first detected browser.
      setChosenBin((cur) => (list.some((b) => b.bin === cur) ? cur : (list[0]?.bin ?? '')))
    })
  }, [])

  const pickBrowser = (bin: string): void => {
    setChosenBin(bin)
    localStorage.setItem('meowork.browser', bin)
  }

  const openBrowser = async (url?: string): Promise<void> => {
    if (!chosenBin) return
    try {
      await window.api.browser.open(serverId, chosenBin, url)
      setProxyPort(await window.api.proxy.port(serverId))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const refresh = useCallback(async (): Promise<void> => {
    setLoading(true)
    setError('')
    try {
      setPorts(await window.api.ports.list(serverId))
      setProxyPort(await window.api.proxy.port(serverId))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [serverId])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const startProxy = async (): Promise<void> => {
    setProxyPort(await window.api.proxy.start(serverId))
  }

  const stopProxy = async (): Promise<void> => {
    await window.api.proxy.stop(serverId)
    setProxyPort(null)
  }

  const copy = (text: string): void => {
    void navigator.clipboard.writeText(text)
    setCopied(text)
    setTimeout(() => setCopied(''), 1200)
  }

  const missingOwners = ports.some((p) => !p.process)

  return (
    <div className={`absolute inset-0 flex flex-col overflow-hidden ${visible ? '' : 'invisible'}`}>
      <div className="flex items-center gap-3 border-b border-edge px-4 py-2.5">
        <span className="text-sm font-medium">Open ports</span>
        <button
          onClick={() => void refresh()}
          disabled={loading}
          className="rounded-md px-2 py-1 text-xs text-mute hover:bg-edge hover:text-ink disabled:opacity-40"
        >
          {loading ? '…' : '↻ refresh'}
        </button>
        <div className="flex-1" />
        {browsers.length > 0 && (
          <div className="flex items-center gap-1 text-xs">
            <select
              value={chosenBin}
              onChange={(e) => pickBrowser(e.target.value)}
              className="max-w-[10rem] rounded-md border border-edge bg-bg px-1.5 py-1 outline-none focus:border-accent"
              title="Browser to open (proxied through this server)"
            >
              {browsers.map((b) => (
                <option key={b.id} value={b.bin}>
                  {b.name}
                </option>
              ))}
            </select>
            <button
              onClick={() => void openBrowser()}
              className="rounded-md bg-accent-dim px-2 py-1 text-accent hover:brightness-125"
              title="Open a fresh browser routed through this server"
            >
              🌐 open
            </button>
          </div>
        )}
        {proxyPort ? (
          <div className="flex items-center gap-2 text-xs">
            <span className="text-mute">SOCKS5</span>
            <button
              onClick={() => copy(`socks5://127.0.0.1:${proxyPort}`)}
              className="rounded-md bg-accent-dim px-2 py-1 font-mono text-accent hover:brightness-125"
              title="Copy — usable from any external browser too"
            >
              {copied === `socks5://127.0.0.1:${proxyPort}` ? 'copied!' : `127.0.0.1:${proxyPort}`}
            </button>
            <button
              onClick={() => void stopProxy()}
              className="rounded-md px-2 py-1 text-mute hover:text-danger"
            >
              stop
            </button>
          </div>
        ) : (
          <button
            onClick={() => void startProxy()}
            className="rounded-md bg-accent-dim px-2.5 py-1 text-xs text-accent hover:brightness-125"
          >
            Start SOCKS5 proxy
          </button>
        )}
      </div>

      {error && <div className="px-4 py-3 text-sm text-danger">{error}</div>}

      <div className="min-h-0 flex-1 select-text overflow-y-auto px-4 py-2">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="text-xs text-mute">
              <th className="py-1.5 pr-4 font-normal">Port</th>
              <th className="py-1.5 pr-4 font-normal">Proto</th>
              <th className="py-1.5 pr-4 font-normal">Address</th>
              <th className="py-1.5 pr-4 font-normal">Process</th>
              <th className="py-1.5 font-normal" />
            </tr>
          </thead>
          <tbody>
            {ports.map((p) => (
              <motion.tr
                key={`${p.proto}:${p.addr}:${p.port}`}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="border-t border-edge/60 hover:bg-edge/30"
              >
                <td className="py-1.5 pr-4 font-mono text-accent">{p.port}</td>
                <td className="py-1.5 pr-4 text-mute">{p.proto}</td>
                <td className="py-1.5 pr-4 font-mono text-xs">{p.addr}</td>
                <td className="py-1.5 pr-4">
                  {p.process ? (
                    <>
                      {p.process} <span className="text-xs text-mute">({p.pid})</span>
                    </>
                  ) : (
                    <span className="text-mute">—</span>
                  )}
                </td>
                <td className="py-1.5 text-right">
                  {p.proto === 'tcp' && browsers.length > 0 && (
                    <button
                      onClick={() => void openBrowser(`http://127.0.0.1:${p.port}`)}
                      className="rounded-md px-1.5 py-0.5 text-xs text-mute hover:bg-edge hover:text-accent"
                      title={`Open http://127.0.0.1:${p.port} on this server in ${
                        browsers.find((b) => b.bin === chosenBin)?.name ?? 'the browser'
                      }`}
                    >
                      open ↗
                    </button>
                  )}
                </td>
              </motion.tr>
            ))}
          </tbody>
        </table>

        {!loading && !error && ports.length === 0 && (
          <div className="py-8 text-center text-sm text-mute">No listening ports found.</div>
        )}
        {missingOwners && (
          <div className="py-3 text-xs text-mute">
            Some process owners are hidden — they belong to other users. Connect as root (or a
            sudo-capable user) to see all of them.
          </div>
        )}
      </div>
    </div>
  )
}
