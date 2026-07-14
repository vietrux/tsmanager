import { execFile } from 'node:child_process'

/** Shown when fontconfig isn't available so the picker is never empty. */
const FALLBACK = [
  'monospace',
  'DejaVu Sans Mono',
  'Ubuntu Mono',
  'Liberation Mono',
  'Noto Sans Mono'
]

/** Font families installed on this machine, via fontconfig (`fc-list`). */
export function listFonts(): Promise<string[]> {
  return new Promise((resolve) => {
    execFile('fc-list', [':', 'family'], { maxBuffer: 8 << 20 }, (err, stdout) => {
      if (err) return resolve(FALLBACK)
      const set = new Set<string>()
      for (const line of stdout.split('\n')) {
        // A line may hold comma-separated localized aliases — the first is canonical.
        const family = line.split(',')[0].trim()
        if (family) set.add(family)
      }
      const fonts = [...set].sort((a, b) => a.localeCompare(b))
      resolve(fonts.length ? fonts : FALLBACK)
    })
  })
}
