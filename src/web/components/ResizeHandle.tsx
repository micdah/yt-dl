import { type JSX, type MouseEvent, type PointerEvent, useEffect, useRef, useState } from 'react'
import classes from './ResizeHandle.module.css'

export interface ResizeHandleProps {
  /** The accessible name, e.g. "Resize folders". */
  label: string
  /** The resized element's edge the handle sits on; dragging away from the element grows it. */
  edge: 'left' | 'right'
  width: number
  min: number
  max: number
  /**
   * Called when a drag starts. Returns where the right edge sits for a given width, up to a
   * constant, for layouts where it doesn't move one-for-one with the width. Only for `right`.
   */
  measureEdge?: () => (width: number) => number
  /** Called on every move while dragging. */
  onResize: (width: number) => void
  /** Called once the drag ends, with the final width. */
  onCommit: (width: number) => void
  onReset: () => void
}

interface Drag {
  pointerId: number
  /** The pointer's x when the edge sat at `edgeAt(from)`. */
  x: number
  from: number
  width: number
  edgeAt: (width: number) => number
  finish: () => void
}

const limitOf = (width: number, min: number, max: number): 'min' | 'max' | undefined =>
  width <= min ? 'min' : width >= max ? 'max' : undefined

/** At a limit the edge can only move one way, which the cursor shows: `e` (east) or `w` (west). */
function cursorAt(edge: 'left' | 'right', limit: 'min' | 'max' | undefined): 'e' | 'w' | undefined {
  if (!limit) return undefined
  return (edge === 'right') === (limit === 'min') ? 'e' : 'w'
}

/** The width, within the limits, whose edge lands nearest `target`; `edgeAt` rises with the width. */
function widthAt(
  target: number,
  edgeAt: (width: number) => number,
  min: number,
  max: number,
): number {
  let low = min
  let high = max
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    if (edgeAt(mid) < target) low = mid + 1
    else high = mid
  }
  return low > min && target - edgeAt(low - 1) < edgeAt(low) - target ? low - 1 : low
}

/** A resizable element's edge: drag to resize, double-click to reset. */
export function ResizeHandle({
  label,
  edge,
  width,
  min,
  max,
  measureEdge,
  onResize,
  onCommit,
  onReset,
}: ResizeHandleProps): JSX.Element {
  const drag = useRef<Drag | null>(null)
  // The live width, kept here so a drag only re-renders the handle.
  const [live, setLive] = useState<number | null>(null)

  useEffect(() => (): void => drag.current?.finish(), [])

  function start(event: PointerEvent<HTMLHRElement>): void {
    if (drag.current || !event.isPrimary || event.button !== 0) return
    event.preventDefault()
    window.getSelection()?.removeAllRanges()
    event.currentTarget.setPointerCapture(event.pointerId)
    // Dragging past a limit moves the pointer off the handle; this keeps it from selecting text.
    const root = document.documentElement
    root.dataset.resizing = cursorAt(edge, limitOf(width, min, max)) ?? ''
    const preventSelect = (selectEvent: Event): void => selectEvent.preventDefault()
    document.addEventListener('selectstart', preventSelect)
    const current: Drag = {
      pointerId: event.pointerId,
      x: event.clientX,
      from: width,
      width,
      edgeAt: (edge === 'right' && measureEdge?.()) || ((elementWidth: number) => elementWidth),
      finish: () => {
        document.removeEventListener('selectstart', preventSelect)
        delete root.dataset.resizing
        drag.current = null
        setLive(null)
        onCommit(current.width)
      },
    }
    drag.current = current
    setLive(width)
  }

  function move(event: PointerEvent<HTMLHRElement>): void {
    const current = drag.current
    if (current?.pointerId !== event.pointerId) return
    // A left edge grows the element as it moves left, so the pointer's movement is mirrored.
    const moved = (event.clientX - current.x) * (edge === 'left' ? -1 : 1)
    const target = current.edgeAt(current.from) + moved
    const next = widthAt(target, current.edgeAt, min, max)
    if (next === current.width) return
    current.width = next
    document.documentElement.dataset.resizing = cursorAt(edge, limitOf(next, min, max)) ?? ''
    setLive(next)
    onResize(next)
  }

  function end(event: PointerEvent<HTMLHRElement>): void {
    if (drag.current?.pointerId === event.pointerId) drag.current.finish()
  }

  return (
    <hr
      aria-orientation="vertical"
      aria-label={label}
      className={classes.handle}
      data-edge={edge}
      data-active={live !== null || undefined}
      data-cursor={cursorAt(edge, limitOf(live ?? width, min, max))}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      // Safari starts a text selection from mousedown even when pointerdown was cancelled.
      onMouseDown={(event: MouseEvent<HTMLHRElement>): void => event.preventDefault()}
      onDoubleClick={onReset}
    />
  )
}
