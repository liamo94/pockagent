import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { snugWidth, TIP_CLASS, TipText } from './Tip'

/** As long as the app's other tooltips wait (App.tsx's TooltipProvider). */
const DELAY_MS = 500
/** Room kept between a tip and the window's edges. */
const EDGE = 8
/** Between a tip and what it describes, as ui/tooltip.tsx's sideOffset. */
const GAP = 4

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

  // A new bubble for each tip, measured at the left edge, not where the last one was put (Bubble).
  return tip && <Bubble key={`${tip.text}|${tip.box.left}|${tip.box.top}`} tip={tip} />
}

/**
 * Above what it describes, or below near the top of the window, kept inside it. It looks like
 * ui/tooltip.tsx's (Tip.tsx), shortcuts as keys, and the mouse passes through it. A title's line
 * breaks stay: a reply's usage and the chat's total are a few short lines, run together they were
 * one hard block (Liam).
 */
function Bubble({ tip }: { tip: Tip }) {
  const ref = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { box } = tip
    snugWidth(el)
    // Its layout size, not getBoundingClientRect's: that's scaled by the zoom it opens with, 95% at
    // first. Held at that width: a fixed box that fits its text only has the room right of where
    // it's put, so one moved near the right edge wrapped (Liam's list). A pixel over, as offsetWidth
    // rounds.
    const [width, height] = [el.offsetWidth + 1, el.offsetHeight]
    el.style.width = `${width}px`
    const centre = box.left + box.width / 2
    const left = Math.min(Math.max(centre - width / 2, EDGE), window.innerWidth - width - EDGE)
    const below = box.top - height - EDGE < 0
    const top = below ? box.bottom + GAP : box.top - height - GAP
    setPlace({ left, top })
  }, [tip])

  return (
    <div
      ref={ref}
      aria-hidden
      style={place ? { left: place.left, top: place.top } : { left: 0, top: 0, visibility: 'hidden' }}
      className={cn(TIP_CLASS, 'pointer-events-none fixed z-[60] animate-in whitespace-pre-line fade-in-0 zoom-in-95')}
    >
      <TipText text={tip.text} />
    </div>
  )
}
