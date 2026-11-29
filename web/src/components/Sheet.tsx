import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react'

export type Snap = 'peek' | 'half' | 'full'

/** Heights the phone sheet rests at. Keep in step with --sheet-peek and --sheet-half in app.css. */
export const PEEK_PX = 111
export const halfPx = () => Math.round(innerHeight * 0.5)

/**
 * Drag the phone's results sheet by its header, like a maps app: it follows the finger and settles
 * at the nearest of three heights (a quick flick goes one step in that direction). A tap with no drag
 * calls `onTap`. Returns the props for the header.
 */
export function useSheetDrag(panel: React.RefObject<HTMLElement | null>, snap: Snap, onSnap: (s: Snap) => void, onTap: () => void) {
  const drag = useRef<{ y: number; at: number; start: number; t: number; v: number; moved: boolean; id: number } | null>(null)
  const swallowClick = useRef(false)

  // A drag leaves an inline transform behind; clear it once the new state has rendered.
  useEffect(() => {
    if (panel.current) panel.current.style.transform = ''
  }, [snap, panel])

  const offsets = () => {
    const h = panel.current!.getBoundingClientRect().height
    return { full: 0, half: Math.max(0, h - halfPx()), peek: Math.max(0, h - PEEK_PX), h }
  }

  const onPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (!panel.current || (e.pointerType === 'mouse' && e.button !== 0)) return
    const m = new DOMMatrixReadOnly(getComputedStyle(panel.current).transform)
    drag.current = { y: e.clientY, at: m.m42, start: m.m42, t: e.timeStamp, v: 0, moved: false, id: e.pointerId }
    swallowClick.current = false
  }

  const onPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current
    if (!d || !panel.current || e.pointerId !== d.id) return
    const dy = e.clientY - d.y
    if (!d.moved) {
      if (Math.abs(dy) < 6) return
      d.moved = true
      e.currentTarget.setPointerCapture(e.pointerId)
      panel.current.style.transition = 'none'
    }
    const { peek } = offsets()
    const next = Math.min(peek, Math.max(0, d.start + dy))
    const dt = Math.max(1, e.timeStamp - d.t)
    d.v = (next - d.at) / dt
    d.at = next
    d.t = e.timeStamp
    panel.current.style.transform = `translateY(${next}px)`
  }

  const onPointerUp = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current
    drag.current = null
    if (!d || !panel.current || e.pointerId !== d.id) return
    if (!d.moved) return
    swallowClick.current = true
    panel.current.style.transition = ''
    const o = offsets()
    const order: Snap[] = ['full', 'half', 'peek']
    let target: Snap
    if (Math.abs(d.v) > 0.5) {
      // A flick: one step the way the finger went from where the drag began.
      const from = order.indexOf(snap)
      target = order[Math.min(2, Math.max(0, from + (d.v > 0 ? 1 : -1)))]
    } else {
      target = order.reduce((best, s) => (Math.abs(o[s] - d.at) < Math.abs(o[best] - d.at) ? s : best), 'peek' as Snap)
    }
    panel.current.style.transform = `translateY(${o[target]}px)`
    if (target === snap) requestAnimationFrame(() => panel.current && (panel.current.style.transform = ''))
    else onSnap(target)
  }

  const onClick = (e: React.MouseEvent) => {
    if (swallowClick.current) {
      swallowClick.current = false
      e.preventDefault()
      e.stopPropagation()
      return
    }
    if ((e.target as HTMLElement).closest('button, a, select, input')) return
    onTap()
  }

  return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, onClickCapture: onClick }
}
