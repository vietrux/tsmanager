import { useEffect, useRef } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { useSettings, termFontStack, termTheme } from '../settings'

export default function TerminalView({
  termId,
  visible
}: {
  termId: string
  visible: boolean
}): React.JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const termRef = useRef<Terminal | null>(null)
  const fontFamily = useSettings((s) => s.fontFamily)
  const fontSize = useSettings((s) => s.terminalFontSize)
  const terminalTheme = useSettings((s) => s.terminalTheme)
  const termOpacity = useSettings((s) => s.termOpacity)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    // Seed from current settings; a separate effect applies later changes.
    const s = useSettings.getState()
    const term = new Terminal({
      theme: termTheme(s.terminalTheme, s.termOpacity),
      fontFamily: termFontStack(s.fontFamily),
      fontSize: s.terminalFontSize,
      cursorBlink: true,
      scrollback: 10_000,
      allowProposedApi: true,
      allowTransparency: true
    })
    termRef.current = term
    // xterm.js has no default copy binding; without this Ctrl+Shift+C does nothing
    term.attachCustomKeyEventHandler((e) => {
      if (e.type === 'keydown' && e.ctrlKey && e.shiftKey && e.code === 'KeyC') {
        const selection = term.getSelection()
        if (selection) void navigator.clipboard.writeText(selection)
        e.preventDefault()
        return false
      }
      return true
    })

    const fit = new FitAddon()
    fitRef.current = fit
    term.loadAddon(fit)
    term.open(el)
    fit.fit()
    void window.api.term.resize(termId, term.cols, term.rows)

    const offData = window.api.term.onData((id, data) => {
      if (id === termId) term.write(data)
    })
    const onInput = term.onData((data) => void window.api.term.write(termId, data))

    const observer = new ResizeObserver(() => {
      if (el.clientWidth === 0 || el.clientHeight === 0) return
      fit.fit()
      void window.api.term.resize(termId, term.cols, term.rows)
    })
    observer.observe(el)

    return () => {
      observer.disconnect()
      offData()
      onInput.dispose()
      term.dispose()
      termRef.current = null
    }
  }, [termId])

  // Live-apply font + theme changes without recreating the terminal.
  useEffect(() => {
    const term = termRef.current
    if (!term) return
    term.options.theme = termTheme(terminalTheme, termOpacity)
    term.options.fontFamily = termFontStack(fontFamily)
    term.options.fontSize = fontSize
    fitRef.current?.fit()
    void window.api.term.resize(termId, term.cols, term.rows)
  }, [fontFamily, fontSize, terminalTheme, termOpacity, termId])

  useEffect(() => {
    if (visible) fitRef.current?.fit()
  }, [visible])

  return (
    <div
      ref={containerRef}
      className={`absolute inset-0 p-2 ${visible ? '' : 'invisible'}`}
    />
  )
}
