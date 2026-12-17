import { useEffect, useLayoutEffect, useRef, useState } from 'react'

/** As long as the app's other tooltips wait (App.tsx's TooltipProvider). */
const DELAY_MS = 500
/** Room kept between a tip and the window's edges. */
const EDGE = 8

interface Tip {
  text: string
  /** The element it describes, where it was when the tip opened. */
  box: DOMRect
}

/**
 * Every `title` shown as the app's own tooltip (Liam's list: "unclear what this icon is"). macOS
 * shows a `title` late or not at all in pockagent's floating window, so the composer's icons and
 * the rest said nothing when you pointed at them. Pointing at an element with a `title`, or
 * reaching it with Tab (as Radix's tooltips show on focus), takes the attribute off while you're on
 * it, so the native one can't show as well, and puts it back as you leave, click, type or scroll.
 */
export function TitleTips() {
  const [tip, setTip] = useState<Tip | null>(null)

  useEffect(() => {
    let target: HTMLElement | null = null
    let title = ''
    let timer: ReturnType<typeof setTimeout> | undefined

    const letGo = (): void => {
      clearTimeout(timer)
      // Unless React has set a new one meanwhile.
      if (target && !target.hasAttribute('title')) target.setAttribute('title', title)
      target?.removeAttribute('aria-description')
      target = null
      setTip(null)
    }
    /** Shows `found`'s title after the delay, if it has one. */
    const describe = (found: HTMLElement | null | undefined): void => {
      const text = found?.getAttribute('title')?.trim()
      if (!found || !text) return
      target = found
      title = found.getAttribute('title')!
      found.removeAttribute('title')
      // VoiceOver reads a title as the description: it stays one while the attribute is off.
      found.setAttribute('aria-description', title)
      timer = setTimeout(() => {
        if (target === found && found.isConnected) setTip({ text, box: found.getBoundingClientRect() })
      }, DELAY_MS)
    }
    const onMove = (e: PointerEvent): void => {
      const under = e.target instanceof Element ? e.target : null
      if (target && under && target.contains(under)) return
      letGo()
      describe(under?.closest<HTMLElement>('[title]'))
    }
    // Keyboard focus only (Tab), not a click's: the pointer has shown it already.
    const onFocus = (e: FocusEvent): void => {
      const el = e.target instanceof HTMLElement ? e.target : null
      if (!el?.matches(':focus-visible') || el === target) return
      letGo()
      describe(el.hasAttribute('title') ? el : null)
    }
    const onBlur = (e: FocusEvent): void => {
      if (e.target === target) letGo()
    }
    const onLeave = (e: PointerEvent): void => {
      if (!e.relatedTarget) letGo()
    }

    document.addEventListener('pointermove', onMove, true)
    document.addEventListener('focusin', onFocus, true)
    document.addEventListener('focusout', onBlur, true)
    document.addEventListener('pointerdown', letGo, true)
    document.addEventListener('pointerout', onLeave, true)
    document.addEventListener('keydown', letGo, true)
    document.addEventListener('scroll', letGo, true)
    window.addEventListener('blur', letGo)
    return () => {
      letGo()
      document.removeEventListener('pointermove', onMove, true)
      document.removeEventListener('focusin', onFocus, true)
      document.removeEventListener('focusout', onBlur, true)
      document.removeEventListener('pointerdown', letGo, true)
      document.removeEventListener('pointerout', onLeave, true)
      document.removeEventListener('keydown', letGo, true)
      document.removeEventListener('scroll', letGo, true)
      window.removeEventListener('blur', letGo)
    }
  }, [])

  return tip && <Bubble tip={tip} />
}

/**
 * Above what it describes, or below near the top of the window, kept inside it. It looks like
 * ui/tooltip.tsx's, and the mouse passes through it.
 */
function Bubble({ tip }: { tip: Tip }) {
  const ref = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState<{ left: number; top: number; arrow: number; below: boolean } | null>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { box } = tip
    const { width, height } = el.getBoundingClientRect()
    const centre = box.left + box.width / 2
    const left = Math.min(Math.max(centre - width / 2, EDGE), window.innerWidth - width - EDGE)
    const below = box.top - height - EDGE < 0
    const top = below ? box.bottom + 6 : box.top - height - 6
    setPlace({ left, top, arrow: centre - left, below })
  }, [tip])

  return (
    <div
      ref={ref}
      aria-hidden
      style={place ? { left: place.left, top: place.top } : { left: 0, top: 0, visibility: 'hidden' }}
      className="pointer-events-none fixed z-[60] w-fit max-w-64 animate-in rounded-md bg-foreground px-3 py-1.5 text-xs text-balance text-background fade-in-0 zoom-in-95"
    >
      {tip.text}
      {place && (
        <span
          style={{ left: place.arrow }}
          className={`absolute size-2.5 -translate-x-1/2 rotate-45 rounded-[2px] bg-foreground ${place.below ? '-top-1' : '-bottom-1'}`}
        />
      )}
    </div>
  )
}
