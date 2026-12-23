import { useLayoutEffect, useRef } from 'react'

/**
 * ⌘K's highlight, drawn once behind the rows and slid to the highlighted one, as Raycast's does,
 * rather than jumping from row to row. It sits in cmdk's sizer, so it scrolls with the rows; the
 * look is in styles.css (`.palette`). It only glides as the highlight moves through the same rows:
 * when it first shows, or the list changes under it, it's put in place at once.
 */
export function PaletteHighlight() {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const bar = ref.current
    const sizer = bar?.parentElement
    if (!bar || !sizer) return
    // Whether the next move should jump: the list itself changed (you typed, results arrived) or
    // its size did. Only the highlight moving within the same rows (arrows, the pointer) glides.
    let jump = true
    let frame = 0
    const place = (): void => {
      frame = 0
      const selected = sizer.querySelector<HTMLElement>('[cmdk-item][data-selected="true"]')
      if (!selected) {
        bar.dataset.shown = 'false'
        jump = true
        return
      }
      // Offsets, not getBoundingClientRect: they're the layout's, so ⌘K's opening zoom (98%)
      // doesn't leave the bar 2% short of its row once the zoom ends.
      let left = 0
      let top = 0
      for (let at: HTMLElement | null = selected; at && at !== sizer; at = at.offsetParent as HTMLElement | null) {
        left += at.offsetLeft
        top += at.offsetTop
      }
      bar.dataset.moving = String(!jump && bar.dataset.shown === 'true')
      bar.style.transform = `translate(${left}px, ${top}px)`
      bar.style.width = `${selected.offsetWidth}px`
      bar.style.height = `${selected.offsetHeight}px`
      bar.dataset.shown = 'true'
      jump = false
    }
    const later = (): void => {
      if (!frame) frame = requestAnimationFrame(place)
    }
    place()
    const changes = new MutationObserver((records) => {
      if (records.some((r) => r.type === 'childList')) jump = true
      later()
    })
    changes.observe(sizer, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-selected'] })
    const sizes = new ResizeObserver(() => {
      jump = true
      later()
    })
    sizes.observe(sizer)
    return () => {
      changes.disconnect()
      sizes.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [])
  return <div ref={ref} aria-hidden data-palette-highlight="" data-shown="false" />
}
