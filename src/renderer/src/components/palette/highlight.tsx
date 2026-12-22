import { useLayoutEffect, useRef } from 'react'

/**
 * ⌘K's highlight, drawn once behind the rows and slid to the highlighted one, as Raycast's does,
 * rather than jumping from row to row. It sits in cmdk's sizer, so it scrolls with the rows; the
 * look is in styles.css (`.palette`). It only glides between rows: when it first shows, or the list
 * changes under it, it's put in place at once.
 */
export function PaletteHighlight() {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const bar = ref.current
    const sizer = bar?.parentElement
    if (!bar || !sizer) return
    let row: Element | null = null
    let frame = 0
    const place = (): void => {
      frame = 0
      const selected = sizer.querySelector('[cmdk-item][data-selected="true"]')
      if (!selected) {
        bar.dataset.shown = 'false'
        row = null
        return
      }
      const box = selected.getBoundingClientRect()
      const origin = sizer.getBoundingClientRect()
      // A new row glides there; the same row (results arriving, the window resizing) just moves.
      bar.dataset.moving = String(row !== null && row !== selected && bar.dataset.shown === 'true')
      bar.style.transform = `translate(${box.left - origin.left}px, ${box.top - origin.top}px)`
      bar.style.width = `${box.width}px`
      bar.style.height = `${box.height}px`
      bar.dataset.shown = 'true'
      row = selected
    }
    const later = (): void => {
      if (!frame) frame = requestAnimationFrame(place)
    }
    place()
    const changes = new MutationObserver(later)
    changes.observe(sizer, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-selected'] })
    const sizes = new ResizeObserver(later)
    sizes.observe(sizer)
    return () => {
      changes.disconnect()
      sizes.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [])
  return <div ref={ref} aria-hidden data-palette-highlight="" data-shown="false" />
}
