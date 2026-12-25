import { createContext, useContext, useLayoutEffect, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'

/**
 * How much the title bar's left side gives up to fit beside its buttons, one step at a time, so
 * nothing runs under them (Liam: the folder, branch and pull request chips did in the small
 * window). Each step keeps what the ones before it gave up.
 */
export const Fit = {
  /** Everything shows. Only the chat's title shortens. */
  full: 0,
  /** The title goes rather than show a letter or two (Liam: "half of the letter A"). VoiceOver still reads it. */
  noTitle: 1,
  /** A long branch name shortens, to about a dozen letters. */
  shortBranch: 2,
  /** Chips lose their words: Temporary is its ghost, Local only its icon, the pull request its icon. */
  icons: 3,
  /** The branch name shortens further, to a few letters. */
  shorterBranch: 4,
  /** The branch chip is its icon. Its name and counts are in its tooltip. */
  branchIcon: 5,
  /** The folder's name shortens too. */
  shortFolder: 6,
} as const

/** The step `useBarFit` chose, for the bar's chips. */
export const FitLevel = createContext<number>(Fit.full)

/** Whether the bar has got to `step`. */
export function useFit(step: number): boolean {
  return useContext(FitLevel) >= step
}

/**
 * The fewest steps that fit everything in `ref`'s width, worked out again when the bar's width
 * changes or what's in it does: its words and labels, or the text size (⌘+ and ⌘−). A step only
 * hides words (sr-only, so they're still there for VoiceOver and for this), never removes them, so
 * taking one doesn't count as a change. It's done before the page paints, so a step never shows.
 */
export function useBarFit(ref: RefObject<HTMLElement | null>): number {
  const [level, setLevel] = useState<number>(Fit.full)
  // A layout effect, so the observer's first look comes before the first paint.
  useLayoutEffect(() => {
    const bar = ref.current
    if (!bar) return
    let width = -1
    let said = contents(bar)
    const refit = (): void => {
      for (const child of Array.from(bar.children)) child.removeAttribute('data-clipped')
      // Each step is narrower than the one before, so a binary search finds the first that fits:
      // three renders at most, not one per step, which counts while the window is resized.
      let low: number = Fit.full
      let high: number = Fit.shortFolder
      while (low < high) {
        const middle = Math.floor((low + high) / 2)
        flushSync(() => setLevel(middle))
        if (fits(bar)) high = middle
        else low = middle + 1
      }
      flushSync(() => setLevel(low))
      // Narrower still than the last step: what's past the edge goes altogether, rather than
      // half-shown and still reached by Tab with its focus ring out of sight.
      const edge = rightEdge(bar)
      for (const child of Array.from(bar.children)) {
        if (child.getBoundingClientRect().right > edge) child.setAttribute('data-clipped', '')
      }
    }
    const resized = new ResizeObserver(([entry]) => {
      if (!entry || entry.contentRect.width === width) return
      width = entry.contentRect.width
      refit()
    })
    const changed = new MutationObserver(() => {
      const now = contents(bar)
      if (now === said) return
      said = now
      refit()
    })
    // A new text size eases in over 150 ms (styles.css), so the change above is measured at the
    // old one, and again once it's there. With Reduce Motion it doesn't ease, and the change is enough.
    const root = document.documentElement
    const eased = (e: TransitionEvent): void => {
      if (e.target === root && e.propertyName === '--text-scale') refit()
    }
    resized.observe(bar)
    changed.observe(bar, { subtree: true, childList: true, characterData: true, attributeFilter: ['aria-label'] })
    changed.observe(root, { attributeFilter: ['style'] })
    root.addEventListener('transitionend', eased)
    return () => {
      resized.disconnect()
      changed.disconnect()
      root.removeEventListener('transitionend', eased)
    }
  }, [ref])
  return level
}

/** What decides the bar's width other than its own: its words, its buttons' labels and the text size. */
function contents(bar: HTMLElement): string {
  const labels = Array.from(bar.querySelectorAll('[aria-label]'), (el) => el.getAttribute('aria-label'))
  const scale = document.documentElement.style.getPropertyValue('--text-scale')
  return [scale, bar.textContent, ...labels].join('\n')
}

const rightEdge = (bar: HTMLElement): number => bar.getBoundingClientRect().right + 0.5

function fits(bar: HTMLElement): boolean {
  const edge = rightEdge(bar)
  for (const child of Array.from(bar.children)) {
    if (child.classList.contains('sr-only')) continue
    if (child.getBoundingClientRect().right > edge) return false
  }
  // Text that shortens says how narrow it may get, in data-fit-min: past that, a letter or two
  // and an ellipsis say less than nothing, so the next step does without it.
  for (const text of Array.from(bar.querySelectorAll<HTMLElement>('[data-fit-min]'))) {
    if (text.scrollWidth > text.clientWidth && text.clientWidth < Number(text.dataset.fitMin)) return false
  }
  return true
}
