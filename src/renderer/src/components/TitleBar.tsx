import { useEffect, useState } from 'react'

const drag = { WebkitAppRegion: 'drag' } as React.CSSProperties
const noDrag = { WebkitAppRegion: 'no-drag' } as React.CSSProperties

function MinimizeIcon(): React.JSX.Element {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <path d="M1 5h8" stroke="currentColor" strokeWidth="1" />
    </svg>
  )
}

function MaximizeIcon(): React.JSX.Element {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <rect x="1" y="1" width="8" height="8" fill="none" stroke="currentColor" strokeWidth="1" />
    </svg>
  )
}

function RestoreIcon(): React.JSX.Element {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <path d="M3 3V1h6v6H7" fill="none" stroke="currentColor" strokeWidth="1" />
      <rect x="1" y="3" width="6" height="6" fill="none" stroke="currentColor" strokeWidth="1" />
    </svg>
  )
}

function CloseIcon(): React.JSX.Element {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <path d="M1 1l8 8M9 1l-8 8" stroke="currentColor" strokeWidth="1" />
    </svg>
  )
}

export default function TitleBar(): React.JSX.Element {
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    window.api.window.isMaximized().then(setMaximized)
    return window.api.window.onMaximized(setMaximized)
  }, [])

  return (
    <div
      style={drag}
      onDoubleClick={() => window.api.window.toggleMaximize()}
      className="flex h-9 shrink-0 items-center justify-between border-b border-edge bg-panel select-none"
    >
      <span className="px-4 text-xs font-semibold tracking-tight text-mute">Meowork</span>
      <div style={noDrag} className="flex h-full text-mute">
        <button
          onClick={() => window.api.window.minimize()}
          title="Minimize"
          className="flex h-full w-11 items-center justify-center hover:bg-edge hover:text-ink"
        >
          <MinimizeIcon />
        </button>
        <button
          onClick={() => window.api.window.toggleMaximize()}
          title={maximized ? 'Restore' : 'Maximize'}
          className="flex h-full w-11 items-center justify-center hover:bg-edge hover:text-ink"
        >
          {maximized ? <RestoreIcon /> : <MaximizeIcon />}
        </button>
        <button
          onClick={() => window.api.window.close()}
          title="Close"
          className="flex h-full w-11 items-center justify-center hover:bg-danger hover:text-white"
        >
          <CloseIcon />
        </button>
      </div>
    </div>
  )
}
