import { readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, dirname, basename, isAbsolute } from 'node:path'

/**
 * Small OpenSSH config parser: Host blocks (wildcards + negation),
 * Include (with globs), first-obtained-wins semantics, IdentityFile
 * accumulation. Match blocks are skipped.
 */

interface Directive {
  /** Host patterns this directive is scoped to; null = global (before any Host). */
  patterns: string[] | null
  key: string
  values: string[]
}

const DEFAULT_CONFIG = join(homedir(), '.ssh', 'config')

export function expandTilde(p: string): string {
  return p.startsWith('~') ? join(homedir(), p.slice(1)) : p
}

function globToRe(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')
  return new RegExp(`^${escaped}$`)
}

function splitArgs(rest: string): string[] {
  return (rest.match(/"[^"]*"|\S+/g) ?? []).map((a) =>
    a.startsWith('"') && a.endsWith('"') ? a.slice(1, -1) : a
  )
}

function expandInclude(pattern: string, _baseDir: string): string[] {
  let p = expandTilde(pattern)
  if (!isAbsolute(p)) p = join(homedir(), '.ssh', p)
  if (p.includes('*') || p.includes('?')) {
    const dir = dirname(p)
    const re = globToRe(basename(p))
    try {
      return readdirSync(dir)
        .filter((n) => re.test(n))
        .sort()
        .map((n) => join(dir, n))
    } catch {
      return []
    }
  }
  return [p]
}

function parseText(text: string, baseDir: string, depth: number): Directive[] {
  if (depth > 5) return []
  const out: Directive[] = []
  let patterns: string[] | null = null
  let skipping = false

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const m = line.match(/^(\S+?)(?:[=\s]\s*)(.*)$/)
    if (!m) continue
    const key = m[1].toLowerCase()
    const values = splitArgs(m[2])

    if (key === 'host') {
      patterns = values
      skipping = false
      out.push({ patterns, key: '@host', values })
      continue
    }
    if (key === 'match') {
      skipping = true
      continue
    }
    if (skipping) continue
    if (key === 'include') {
      for (const inc of values) {
        for (const file of expandInclude(inc, baseDir)) {
          try {
            out.push(...parseText(readFileSync(file, 'utf8'), dirname(file), depth + 1))
          } catch {
            // unreadable include — same as OpenSSH, ignore
          }
        }
      }
      continue
    }
    out.push({ patterns, key, values })
  }
  return out
}

function hostMatches(patterns: string[], host: string): boolean {
  let matched = false
  for (const p of patterns) {
    if (p.startsWith('!')) {
      if (globToRe(p.slice(1)).test(host)) return false
    } else if (globToRe(p).test(host)) {
      matched = true
    }
  }
  return matched
}

function load(file: string): Directive[] {
  try {
    return parseText(readFileSync(file, 'utf8'), dirname(file), 0)
  } catch {
    return []
  }
}

/**
 * Options applying to `host`, lowercased key -> values.
 * First match wins per key, except identityfile which accumulates.
 */
export function resolveHost(host: string, file = DEFAULT_CONFIG): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const d of load(file)) {
    if (d.key === '@host') continue
    if (d.patterns && !hostMatches(d.patterns, host)) continue
    if (d.key === 'identityfile') {
      ;(out.identityfile ??= []).push(...d.values)
    } else if (!(d.key in out)) {
      out[d.key] = d.values
    }
  }
  return out
}

/** Concrete (non-wildcard, non-negated) Host aliases, in file order. */
export function listHosts(file = DEFAULT_CONFIG): string[] {
  const hosts: string[] = []
  for (const d of load(file)) {
    if (d.key !== '@host') continue
    for (const p of d.values) {
      if (!p.includes('*') && !p.includes('?') && !p.startsWith('!') && !hosts.includes(p)) {
        hosts.push(p)
      }
    }
  }
  return hosts
}
