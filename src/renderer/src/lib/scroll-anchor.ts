/**
 * Keeping your place in a chat when its column changes width (the window resized, the sidebar shown
 * or hidden). The replies rewrap, so the same scroll position shows other text: instead the text
 * that was at the top of the list stays at the top. MessageList notes it as you scroll and puts it
 * back after each change of width.
 */

/**
 * The text at the top of the list: a character in a text node (`offset`), or a row of the list
 * when there's no text there (a picture, the gap between messages), `offset` -1. `top` is how far
 * below the top of the list it was, in px.
 */
export interface ScrollAnchor {
  node: Node
  offset: number
  top: number
}

/** Where to look for the text you're reading: px below the top of the list, the nearest first. */
const PROBE_YS = [8, 24, 40, 56, 72]

/** The character's box, or null when it has none (a node that's gone or empty). */
function characterTop(node: Text, offset: number): number | null {
  const length = node.data.length
  if (!node.isConnected || length === 0) return null
  const at = Math.min(Math.max(offset, 0), length - 1)
  const range = document.createRange()
  range.setStart(node, at)
  range.setEnd(node, at + 1)
  return range.getClientRects()[0]?.top ?? null
}

/** Where the anchor is now, in px below the top of the list, or null if it's no longer there. */
export function anchorTop(anchor: ScrollAnchor, scroller: Element): number | null {
  if (!anchor.node.isConnected) return null
  const top =
    anchor.offset >= 0 && anchor.node instanceof Text
      ? characterTop(anchor.node, anchor.offset)
      : anchor.node instanceof Element
        ? anchor.node.getBoundingClientRect().top
        : null
  return top === null ? null : top - scroller.getBoundingClientRect().top
}

/**
 * What's at the top of `scroller` now: a character near the top, tried at the left, the middle and
 * the right of the column (your messages sit at the right); or else the element there, like a
 * picture, or the first row of `list` (a child with `data-index`) still showing.
 */
export function anchorAt(scroller: Element, list: Element): ScrollAnchor | null {
  const view = scroller.getBoundingClientRect()
  const column = list.getBoundingClientRect()
  const xs = [column.left + 40, column.left + column.width / 2, column.right - 40]
  for (const dy of PROBE_YS) {
    const y = view.top + dy
    for (const x of xs) {
      const caret = document.caretPositionFromPoint(x, y)
      const node = caret?.offsetNode
      if (!(node instanceof Text) || !list.contains(node) || !node.data.trim()) continue
      const top = characterTop(node, caret!.offset)
      // Away from any text the caret goes to the nearest, which can be far off.
      if (top !== null && Math.abs(top - y) < 16) return { node, offset: caret!.offset, top: top - view.top }
    }
  }
  const there = document.elementFromPoint(xs[1]!, view.top + PROBE_YS[0]!)
  if (there && there !== list && list.contains(there))
    return { node: there, offset: -1, top: there.getBoundingClientRect().top - view.top }
  for (const row of list.querySelectorAll(':scope > [data-index]')) {
    const box = row.getBoundingClientRect()
    if (box.bottom > view.top) return { node: row, offset: -1, top: box.top - view.top }
  }
  return null
}

/**
 * The scroll position that puts the anchor back where it was (`saved` px below the top), now it's
 * at `now`, within what the list can scroll to; or null when it's there already, within half a
 * pixel, so it doesn't nudge the list for nothing.
 */
export function keptScrollTop(scrollTop: number, saved: number, now: number, maxScrollTop: number): number | null {
  const shift = now - saved
  if (Math.abs(shift) < 0.5) return null
  const next = Math.min(Math.max(scrollTop + shift, 0), Math.max(maxScrollTop, 0))
  return next === scrollTop ? null : next
}

/**
 * The text held in place after the column changed width: until `until`, with the list at
 * `scrollTop` as the hold (or the virtualiser placing rows for it) last left it.
 */
export interface PlaceHold {
  anchor: ScrollAnchor
  until: number
  scrollTop: number
}

/**
 * The hold still standing at `now` with the list at `scrollTop`, or null. It ends after `until`,
 * and at once when something else scrolled the list (Page Down, the scrollbar, ⌥↓ to a message,
 * a find jumping to a match): that's you moving on, which the hold mustn't undo. Within a pixel
 * counts as where it was left, as the list rounds scroll positions to the screen's pixels.
 */
export function stillHeld(hold: PlaceHold | null, scrollTop: number, now: number): PlaceHold | null {
  if (!hold || now > hold.until || Math.abs(scrollTop - hold.scrollTop) > 1) return null
  return hold
}
