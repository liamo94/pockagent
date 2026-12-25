import { useCallback, useEffect, useLayoutEffect, useRef, type RefCallback } from 'react'
import autoAnimate, { type AnimationController, type AutoAnimationPlugin } from '@formkit/auto-animate'

/** How long a list's items take to come, go and move (12.14). */
export const LIST_MS = 150

export const reducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * How a list's items come, go and move (12.14), for auto-animate: an item fades in, growing from
 * `scale`, and fades out the same way, while the others slide to their new places from where they
 * were (FLIP: measured before and after, then moved back and let go). With Reduce Motion items
 * only fade, and the others move at once. A plugin rather than auto-animate's options, which turn
 * everything off with Reduce Motion.
 */
export function listMotion(scale: number): AutoAnimationPlugin {
  return (el, action, newCoords, oldCoords) => {
    const timing = { duration: LIST_MS, easing: 'ease-out' }
    const still = reducedMotion()
    const shown = { opacity: 1, transform: 'scale(1)' }
    const hidden = { opacity: 0, transform: still ? 'scale(1)' : `scale(${scale})` }
    if (action === 'add') return new KeyframeEffect(el, [hidden, shown], timing)
    if (action === 'remove') return new KeyframeEffect(el, [shown, hidden], timing)
    const dx = oldCoords && newCoords ? oldCoords.left - newCoords.left : 0
    const dy = oldCoords && newCoords ? oldCoords.top - newCoords.top : 0
    if (still || (!dx && !dy)) return new KeyframeEffect(el, [], { duration: 0 })
    return new KeyframeEffect(
      el,
      [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }],
      timing,
    )
  }
}

/** Sidebar rows fade without growing, which would blur their text; attachment chips grow from 95%, as menus do. */
export const rowMotion = listMotion(1)
export const chipMotion = listMotion(0.95)

/**
 * Animates the list the returned ref is on (12.14), but not while `paused`, nor as `view` changes:
 * a new search or filter swaps every row, which would be busy. auto-animate hears a change as the
 * DOM changes, after this layout effect has turned it off; it's back on a frame later.
 */
export function useListMotion<T extends HTMLElement>(
  plugin: AutoAnimationPlugin,
  view = '',
  paused = false,
): RefCallback<T> {
  const controller = useRef<AnimationController | null>(null)
  const ref = useCallback(
    (el: T | null) => {
      controller.current = el ? autoAnimate(el, plugin) : null
    },
    [plugin],
  )
  useLayoutEffect(() => {
    const animation = controller.current
    if (!animation) return
    animation.disable()
    if (paused) return
    const frame = requestAnimationFrame(() => animation.enable())
    return () => cancelAnimationFrame(frame)
  }, [view, paused])
  return ref
}

/**
 * useListMotion for a list that draws only the rows near the screen (the sidebar, 10x hunt).
 * Scrolling draws rows and takes others away, which mustn't fade or slide, so `quiet` (called as
 * the list scrolls) turns it off at once, and it comes back once the list has been still a moment.
 */
export function useScrolledListMotion<T extends HTMLElement>(
  plugin: AutoAnimationPlugin,
  view = '',
  paused = false,
): { ref: RefCallback<T>; quiet: () => void } {
  const controller = useRef<AnimationController | null>(null)
  const still = useRef<ReturnType<typeof setTimeout>>(undefined)
  const held = useRef(paused)
  const ref = useCallback(
    (el: T | null) => {
      controller.current = el ? autoAnimate(el, plugin) : null
    },
    [plugin],
  )
  useLayoutEffect(() => {
    held.current = paused
    const animation = controller.current
    if (!animation) return
    animation.disable()
    if (paused) return
    const frame = requestAnimationFrame(() => animation.enable())
    return () => cancelAnimationFrame(frame)
  }, [view, paused])
  const quiet = useCallback(() => {
    controller.current?.disable()
    clearTimeout(still.current)
    // auto-animate's idea of where each row is catches up within half a second of a move.
    still.current = setTimeout(() => {
      if (!held.current) controller.current?.enable()
    }, 700)
  }, [])
  useEffect(() => () => clearTimeout(still.current), [])
  return { ref, quiet }
}
