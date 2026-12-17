/** How long a scrollbar stays after the last scroll, as macOS keeps its own. */
const SHOWN_FOR_MS = 1000

/**
 * Scrollbars show while something scrolls and fade a second after, as macOS's do (Liam: the
 * sidebar's sat beside its edge like a second line). It marks the scrolling element
 * `data-scrolling` for styles.css: Chromium doesn't repaint a scrollbar when `:hover` changes,
 * but does when an attribute does.
 */
export function showScrollbarsWhileScrolling(): void {
  const timers = new WeakMap<Element, number>()
  document.addEventListener(
    'scroll',
    (e) => {
      const el = e.target instanceof Element ? e.target : document.scrollingElement
      if (!el) return
      el.setAttribute('data-scrolling', '')
      clearTimeout(timers.get(el))
      timers.set(
        el,
        window.setTimeout(() => el.removeAttribute('data-scrolling'), SHOWN_FOR_MS),
      )
    },
    { capture: true, passive: true },
  )
}
