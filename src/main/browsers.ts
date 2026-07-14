import { execFile, spawn } from 'node:child_process'
import type { BrowserInfo } from '../shared/types'

// Only Chromium-family browsers — they accept --proxy-server and --user-data-dir.
// (Firefox needs a prefs-configured profile, so it's intentionally excluded.)
const CANDIDATES: { id: string; name: string; bins: string[] }[] = [
  { id: 'chrome', name: 'Google Chrome', bins: ['google-chrome-stable', 'google-chrome'] },
  { id: 'chromium', name: 'Chromium', bins: ['chromium', 'chromium-browser'] },
  { id: 'brave', name: 'Brave', bins: ['brave-browser', 'brave'] },
  { id: 'edge', name: 'Microsoft Edge', bins: ['microsoft-edge-stable', 'microsoft-edge'] },
  { id: 'vivaldi', name: 'Vivaldi', bins: ['vivaldi-stable', 'vivaldi'] },
  { id: 'opera', name: 'Opera', bins: ['opera'] }
]

/** Chromium-based browsers found on PATH, one entry per browser (first bin that resolves). */
export function detectBrowsers(): Promise<BrowserInfo[]> {
  const bins = CANDIDATES.flatMap((c) => c.bins)
  const script = `for b in ${bins.join(' ')}; do p=$(command -v "$b" 2>/dev/null) && printf '%s\\t%s\\n' "$b" "$p"; done`
  return new Promise((resolve) => {
    // A trailing `command -v` miss makes the script exit non-zero — stdout is still valid.
    execFile('sh', ['-lc', script], { timeout: 5000 }, (_err, stdout) => {
      const found: BrowserInfo[] = []
      const seen = new Set<string>()
      for (const line of (stdout || '').split('\n')) {
        const [bin, path] = line.split('\t')
        // Accept only real executable paths (guards against shell alias output).
        if (!bin || !path || !path.startsWith('/')) continue
        const c = CANDIDATES.find((c) => c.bins.includes(bin))
        if (!c || seen.has(c.id)) continue
        seen.add(c.id)
        found.push({ id: c.id, name: c.name, bin: path.trim() })
      }
      resolve(found)
    })
  })
}

/** Launch a Chromium browser through the SOCKS proxy in an isolated, detached process. */
export function launchBrowser(opts: {
  bin: string
  socksPort: number
  profileDir: string
  url: string
}): void {
  const args = [
    `--proxy-server=socks5://127.0.0.1:${opts.socksPort}`,
    '--proxy-bypass-list=<-loopback>', // route loopback THROUGH the proxy (reach remote ports)
    `--user-data-dir=${opts.profileDir}`, // fresh, isolated profile — separate from the daily browser
    '--no-first-run',
    '--no-default-browser-check',
    opts.url
  ]
  const child = spawn(opts.bin, args, { detached: true, stdio: 'ignore' })
  child.on('error', (e) => console.error('browser launch failed:', e.message))
  child.unref()
}
