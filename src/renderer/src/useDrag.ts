import { useCallback, useRef } from 'react'

/**
 * Start a pointer drag: `onMove` gets the live (dx, dy) from the press point
 * until the button is released. Sets a body cursor and blocks selection while
 * dragging. Returns an onMouseDown handler.
 */
export function useDrag(
  onMove: (dx: number, dy: number) => void,
  cursor: 'col-resize' | 'row-resize'
): (e: React.MouseEvent) => void {
  const moveRef = useRef(onMove)
  moveRef.current = onMove

  return useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      const startX = e.clientX
      const startY = e.clientY
      const prevCursor = document.body.style.cursor
      const prevSelect = document.body.style.userSelect
      document.body.style.cursor = cursor
      document.body.style.userSelect = 'none'

      const move = (ev: MouseEvent): void => moveRef.current(ev.clientX - startX, ev.clientY - startY)
      const up = (): void => {
        window.removeEventListener('mousemove', move)
        window.removeEventListener('mouseup', up)
        document.body.style.cursor = prevCursor
        document.body.style.userSelect = prevSelect
      }
      window.addEventListener('mousemove', move)
      window.addEventListener('mouseup', up)
    },
    [cursor]
  )
}
