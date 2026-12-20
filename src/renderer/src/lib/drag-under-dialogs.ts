import { useEffect } from 'react'
import { api } from './api'

/** How far the pointer goes before it's a drag rather than a click, as for the title (Header.tsx). */
const DRAG_AFTER = 4

/** A Radix dialog or menu is open: they sit straight under body (styles.css, `.drag-region`). */
const somethingOpen = (): boolean =>
  !!document.querySelector(
    "body > [role='dialog'], body > [data-radix-popper-content-wrapper] > :is([role='menu'], [role='dialog'])",
  )

/**
 * The top bar's empty space under the point, if a dialog or menu covers it: not the dialog itself
 * where it reaches the bar, and not the bar's buttons, which a click on just closes it as before.
 */
function barUnder(x: number, y: number): boolean {
  // By where things are, not elementsFromPoint: a modal dialog turns the page's pointer events
  // off, and elementsFromPoint skips what has none.
  const inside = (el: Element): boolean => {
    const r = el.getBoundingClientRect()
    return x >= r.left && x < r.right && y >= r.top && y < r.bottom
  }
  if (document.elementFromPoint(x, y)?.closest("[role='dialog'], [role='menu'], [data-radix-popper-content-wrapper]"))
    return false
  const bar = [...document.querySelectorAll('.drag-region')].find(inside)
  return !!bar && ![...bar.querySelectorAll("button, input, a, [role='button']")].some(inside)
}

/**
 * Drags the window by the top bar while a dialog or menu is open (Liam's list: ⌘K's Link folder…
 * stopped you moving it). The bar isn't a drag area then, so a click on it reaches the page and
 * closes what's open; macOS keeps a click on a drag area for itself (styles.css). So this moves
 * the window itself, as the title does: a press there is held back from the dialog, the window
 * follows the pointer once it's gone a few points, and a press let go where it started goes on to
 * the dialog, which closes as it did.
 */
export function useDragUnderDialogs(): void {
  useEffect(() => {
    // The press handed on to the dialog after a click, which this lets through.
    let passing = false
    const onPointerDown = (e: PointerEvent): void => {
      if (passing || e.button !== 0 || e.pointerType === 'touch') return
      if (!somethingOpen() || !barUnder(e.clientX, e.clientY)) return
      e.preventDefault()
      e.stopPropagation()
      const target = e.target instanceof Element ? e.target : document.body
      const start = { x: e.clientX, y: e.clientY }
      let moving = false
      // Moves keep coming once the pointer leaves the window, while the window follows it.
      target.setPointerCapture?.(e.pointerId)
      const onMove = (m: PointerEvent): void => {
        if (m.pointerId !== e.pointerId) return
        if (!moving) {
          if (Math.hypot(m.clientX - start.x, m.clientY - start.y) < DRAG_AFTER) return
          moving = true
          api.window.startDrag()
        }
        api.window.drag()
      }
      const onUp = (u: PointerEvent): void => {
        if (u.pointerId !== e.pointerId) return
        window.removeEventListener('pointermove', onMove, true)
        window.removeEventListener('pointerup', onUp, true)
        window.removeEventListener('pointercancel', onUp, true)
        if (moving || u.type === 'pointercancel') return
        // A click: the press the dialog didn't get, so it closes as a click outside it always has.
        passing = true
        try {
          target.dispatchEvent(
            new PointerEvent('pointerdown', {
              bubbles: true,
              cancelable: true,
              composed: true,
              clientX: start.x,
              clientY: start.y,
              screenX: e.screenX,
              screenY: e.screenY,
              button: 0,
              buttons: 1,
              pointerId: e.pointerId,
              pointerType: e.pointerType,
              isPrimary: true,
            }),
          )
        } finally {
          passing = false
        }
      }
      window.addEventListener('pointermove', onMove, true)
      window.addEventListener('pointerup', onUp, true)
      window.addEventListener('pointercancel', onUp, true)
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => window.removeEventListener('pointerdown', onPointerDown, true)
  }, [])
}
