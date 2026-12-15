import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

/**
 * Eases its height to what's inside it in 120 ms (12.14), as the composer grows with your text or
 * gains a row of attachments; with Reduce Motion it changes at once. What's inside takes its new
 * size straight away and shows as the box opens. `overflow: clip`, not hidden, which the caret
 * could scroll, hiding the top line.
 */
export function SmoothHeight({ children }: { children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState<number>()
  useLayoutEffect(() => {
    const el = inner.current
    if (!el) return
    const observer = new ResizeObserver(() => setHeight(el.offsetHeight))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return (
    <div
      style={{ height }}
      className="overflow-clip transition-[height] duration-[120ms] ease-out motion-reduce:transition-none"
    >
      <div ref={inner}>{children}</div>
    </div>
  )
}
