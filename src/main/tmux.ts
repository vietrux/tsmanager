import { connections } from './connections'
import type { TmuxSession } from '../shared/types'

// Tab separator: tmux passes it through verbatim (unlike \x1f, which tmux
// escapes to the literal text "\037"). Numeric fields come first and the
// name goes last, so a name containing a tab still parses correctly.
const FS = '\t'

export async function listSessions(serverId: string): Promise<TmuxSession[]> {
  const format = ['#{session_windows}', '#{session_attached}', '#{session_created}', '#{session_name}'].join(FS)
  const { code, stdout } = await connections.exec(
    serverId,
    `tmux list-sessions -F '${format}' 2>/dev/null`
  )
  // Exit 1 with no output = no tmux server running; treat as empty, not error
  if (code !== 0) return []
  return stdout
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const parts = line.split(FS)
      const [windows, attached, created] = parts
      return {
        name: parts.slice(3).join(FS),
        windows: Number(windows),
        attached: attached !== '0',
        createdAt: Number(created) * 1000
      }
    })
}

/** Shell-quote a tmux session name for use inside a command line. */
export function quoteSession(name: string): string {
  return `'${name.replaceAll("'", `'\\''`)}'`
}
