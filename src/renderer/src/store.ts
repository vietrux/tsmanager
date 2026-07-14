import { create } from 'zustand'
import type { ConnStatus, TmuxSession, ServerListItem } from '../../shared/types'

export interface TermTab {
  kind: 'term'
  id: string
  termId: string
  serverId: string
  title: string
}

export interface PortsTab {
  kind: 'ports'
  id: string
  serverId: string
  title: string
}

export interface FilesTab {
  kind: 'files'
  id: string
  serverId: string
  title: string
}

export interface FileViewTab {
  kind: 'file'
  id: string
  serverId: string
  path: string
  title: string
}

export interface DockerTab {
  kind: 'docker'
  id: string
  serverId: string
  title: string
}

export interface ProcsTab {
  kind: 'procs'
  id: string
  serverId: string
  title: string
}

export type Tab = TermTab | PortsTab | FilesTab | FileViewTab | DockerTab | ProcsTab

/** One split-view cell; shows one tab (or a placeholder). */
export interface Pane {
  tabId: string | null
}

interface AppState {
  vaultChecked: boolean
  vaultExists: boolean
  unlocked: boolean
  servers: ServerListItem[]
  connStatus: Record<string, ConnStatus>
  connError: Record<string, string | undefined>
  connWarnings: Record<string, string[] | undefined>
  tmuxSessions: Record<string, TmuxSession[]>
  tabs: Tab[]
  panes: Pane[]
  focusedPane: number

  setVault: (exists: boolean, unlocked: boolean) => void
  setServers: (servers: ServerListItem[]) => void
  setConnStatus: (serverId: string, status: ConnStatus, error?: string, warnings?: string[]) => void
  setTmuxSessions: (serverId: string, sessions: TmuxSession[]) => void
  addTab: (tab: Tab) => void
  closeTab: (id: string) => void
  /** Show a tab: focuses its pane if visible, else assigns it to the focused pane. */
  activateTab: (id: string) => void
  setFocusedPane: (index: number) => void
  splitPane: () => void
  closePane: (index: number) => void
  reset: () => void
}

export const useStore = create<AppState>((set) => ({
  vaultChecked: false,
  vaultExists: false,
  unlocked: false,
  servers: [],
  connStatus: {},
  connError: {},
  connWarnings: {},
  tmuxSessions: {},
  tabs: [],
  panes: [{ tabId: null }],
  focusedPane: 0,

  setVault: (exists, unlocked) => set({ vaultChecked: true, vaultExists: exists, unlocked }),
  setServers: (servers) => set({ servers }),
  setConnStatus: (serverId, status, error, warnings) =>
    set((s) => ({
      connStatus: { ...s.connStatus, [serverId]: status },
      connError: { ...s.connError, [serverId]: error },
      connWarnings: { ...s.connWarnings, [serverId]: warnings }
    })),
  setTmuxSessions: (serverId, sessions) =>
    set((s) => ({ tmuxSessions: { ...s.tmuxSessions, [serverId]: sessions } })),
  // Re-adding an existing tab id just shows it (e.g. one ports tab per server)
  addTab: (tab) =>
    set((s) => {
      const tabs = s.tabs.some((t) => t.id === tab.id) ? s.tabs : [...s.tabs, tab]
      const shownAt = s.panes.findIndex((p) => p.tabId === tab.id)
      if (shownAt !== -1) return { tabs, focusedPane: shownAt }
      return {
        tabs,
        panes: s.panes.map((p, i) => (i === s.focusedPane ? { tabId: tab.id } : p))
      }
    }),
  closeTab: (id) =>
    set((s) => {
      const tabs = s.tabs.filter((t) => t.id !== id)
      const shown = new Set(s.panes.map((p) => p.tabId))
      const fallback = [...tabs].reverse().find((t) => !shown.has(t.id))?.id ?? null
      return {
        tabs,
        panes: s.panes.map((p) => (p.tabId === id ? { tabId: fallback } : p))
      }
    }),
  activateTab: (id) =>
    set((s) => {
      const shownAt = s.panes.findIndex((p) => p.tabId === id)
      if (shownAt !== -1) return { focusedPane: shownAt }
      return { panes: s.panes.map((p, i) => (i === s.focusedPane ? { tabId: id } : p)) }
    }),
  setFocusedPane: (index) => set({ focusedPane: index }),
  splitPane: () =>
    set((s) =>
      s.panes.length >= 4
        ? s
        : { panes: [...s.panes, { tabId: null }], focusedPane: s.panes.length }
    ),
  closePane: (index) =>
    set((s) => {
      if (s.panes.length <= 1) return s
      const panes = s.panes.filter((_, i) => i !== index)
      return { panes, focusedPane: Math.min(s.focusedPane, panes.length - 1) }
    }),
  reset: () =>
    set({
      unlocked: false,
      servers: [],
      connStatus: {},
      connError: {},
      connWarnings: {},
      tmuxSessions: {},
      tabs: [],
      panes: [{ tabId: null }],
      focusedPane: 0
    })
}))
