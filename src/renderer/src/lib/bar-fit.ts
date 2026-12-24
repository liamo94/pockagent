import { createContext, useContext, useEffect, useState, type RefObject } from 'react'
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
 * changes or what's in it does. What's in it is what its `data-fit` attributes say, which stay the
 * same at every step, so the steps don't set it off again. It's done before the page paints, so a
 * step never shows.
 */
export function useBarFit(ref: RefObject<HTMLElement | null>): number {
  const [level, setLevel] = useState<number>(Fit.full)
  useEffect(() => {
    const bar = ref.current
    if (!bar) return
    let width = -1
    let said = contents(bar)
    const refit = (): void => {
      flushSync(() => setLevel(Fit.full))
      for (let step: number = Fit.full; step < Fit.shortFolder && !fits(bar); step++) {
        const next = step + 1
        flushSync(() => setLevel(next))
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
    resized.observe(bar)
    changed.observe(bar, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-fit'] })
    return () => {
      resized.disconnect()
      changed.disconnect()
    }
  }, [ref])
  return level
}

function contents(bar: HTMLElement): string {
  return Array.from(bar.querySelectorAll('[data-fit]'), (el) => el.getAttribute('data-fit')).join('\n')
}

function fits(bar: HTMLElement): boolean {
  const edge = bar.getBoundingClientRect().right + 0.5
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
