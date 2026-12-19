import { splitShortcuts } from '@/lib/shortcut-text'

/**
 * The look every tooltip shares: ui/tooltip.tsx's and TitleTips' (a `title`). The toast's colours
 * (styles.css), as macOS's own tooltips are light in light mode and dark in dark. Short lines,
 * balanced, and as wide as they are (snugWidth). Line heights are ratios, so they follow ⌘+.
 */
export const TIP_CLASS =
  'w-fit max-w-72 rounded-lg border border-(--toast-border) bg-(--toast) px-2 py-1 text-xs leading-normal text-balance text-(--toast-foreground) shadow-lg'

/** A tooltip's words, with each shortcut as a key ("code blocks for shortcuts", Liam). */
export function TipText({ text }: { text: string }) {
  return splitShortcuts(text).map((part, i) =>
    'keys' in part ? (
      <kbd
        key={i}
        className="mx-px inline-block rounded-[0.3rem] border border-(--toast-border) bg-(--toast-foreground)/8 px-1 align-[0.0625rem] font-sans text-2xs leading-tight whitespace-nowrap"
      >
        {part.keys}
      </kbd>
    ) : (
      part.text
    ),
  )
}

/**
 * Narrows a tooltip to its words. Wrapped text keeps a box at its max-width, so balanced lines
 * left a wide gap on the right (Liam: "too much padding on right"), and CSS can't shrink a box to
 * wrapped text. So: the narrowest width that takes no more lines than the full one, found by
 * halving, and never under min-content (its longest word or key): too narrow for one, a box
 * overflows rather than growing taller, and "Attach" shrank to nothing. Narrowing to the longest
 * line measured instead could wrap a line again.
 */
export function snugWidth(el: HTMLElement): void {
  el.style.width = 'min-content'
  let narrow = el.offsetWidth - 1
  el.style.width = ''
  const full = el.offsetWidth
  const height = el.offsetHeight
  let wide = full
  while (wide - narrow > 1) {
    const mid = Math.floor((narrow + wide) / 2)
    el.style.width = `${mid}px`
    if (el.offsetHeight > height) narrow = mid
    else wide = mid
  }
  el.style.width = wide < full ? `${wide}px` : ''
}
