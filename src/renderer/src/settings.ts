import { create } from 'zustand'
import type { ITheme } from '@xterm/xterm'

export type Theme = 'dark' | 'light'

export interface Settings {
  /** App chrome theme. */
  theme: Theme
  /** Terminal palette — independent of the app theme. */
  terminalTheme: Theme
  /** Terminal font family; '' = the built-in mono stack. */
  fontFamily: string
  terminalFontSize: number
  /** Base font size (px) — scales the whole UI (Tailwind rem units). */
  uiFontSize: number
  fullscreen: boolean
  /** App background opacity (%) — lower shows more of the blurred desktop. */
  bgOpacity: number
  /** Terminal background opacity (%) — over the app background. */
  termOpacity: number
}

const DEFAULTS: Settings = {
  theme: 'dark',
  terminalTheme: 'dark',
  fontFamily: '',
  terminalFontSize: 13,
  uiFontSize: 16,
  fullscreen: false,
  bgOpacity: 70,
  termOpacity: 80
}

export const UI_FONT_RANGE = { min: 11, max: 22 } as const
export const TERM_FONT_RANGE = { min: 9, max: 28 } as const
export const BG_OPACITY_RANGE = { min: 10, max: 100 } as const
export const TERM_OPACITY_RANGE = { min: 0, max: 100 } as const

const MONO_STACK =
  "'JetBrainsMono Nerd Font', 'JetBrains Mono', 'Fira Code', ui-monospace, monospace"

/** Prepend the chosen family to the default mono fallbacks. */
export function termFontStack(family: string): string {
  return family ? `'${family}', ${MONO_STACK}` : MONO_STACK
}

export const TERM_THEMES: Record<Theme, ITheme> = {
  dark: {
    background: '#09090b',
    foreground: '#e4e4e7',
    cursor: '#34d399',
    selectionBackground: '#34d39933'
  },
  light: {
    background: '#ffffff',
    foreground: '#18181b',
    cursor: '#059669',
    selectionBackground: '#05966933'
  }
}

/** Terminal theme with the background at the given opacity (#RRGGBBAA). */
export function termTheme(theme: Theme, opacityPct: number): ITheme {
  const base = TERM_THEMES[theme]
  const alpha = Math.round((opacityPct / 100) * 255)
    .toString(16)
    .padStart(2, '0')
  return { ...base, background: `${base.background}${alpha}` }
}

const KEY = 'meowork.settings'

function load(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }
  } catch {
    return DEFAULTS
  }
}

interface SettingsState extends Settings {
  update: (patch: Partial<Settings>) => void
}

export const useSettings = create<SettingsState>((set) => ({
  ...load(),
  update: (patch) =>
    set((s) => {
      const { update: _u, ...next } = { ...s, ...patch }
      localStorage.setItem(KEY, JSON.stringify(next))
      return patch
    })
}))
