import type { Chat } from '@shared/types'

/**
 * One item of the sidebar's list, which draws only the items near the screen (10x hunt): Pinned as
 * one block, a chat with the date heading over it, Done, or the place to drop a first pin.
 */
export type Entry =
  | { kind: 'pin-here'; key: string }
  | { kind: 'pinned'; key: string }
  | { kind: 'done'; key: string }
  | {
      kind: 'row'
      key: string
      chat: Chat
      heading?: string
      snippet?: string | null
      searching?: boolean
      drags?: boolean
    }

/**
 * The list's items in order. A search shows its results alone, by relevance, with no headings.
 * Otherwise: the place to drop a first pin (while a row is dragged and nothing's pinned), Pinned,
 * every other chat (under its date heading, keyed by the first chat under each), then Done and,
 * opened, its chats. Done stays in view at the bottom of the list while you scroll (Liam).
 */
export function sidebarEntries(list: {
  found: { chat: Chat; snippet: string | null }[] | null
  pinned: Chat[]
  unpinned: Chat[]
  archived: Chat[]
  headings: Map<string, string>
  dragging: boolean
  showArchived: boolean
}): Entry[] {
  const { found, pinned, unpinned, archived, headings, dragging, showArchived } = list
  if (found) return found.map(({ chat, snippet }) => ({ kind: 'row', key: chat.id, chat, snippet, searching: true }))
  return [
    ...(pinned.length === 0 && dragging ? [{ kind: 'pin-here' as const, key: 'pin-here' }] : []),
    ...(pinned.length > 0 ? [{ kind: 'pinned' as const, key: 'pinned' }] : []),
    ...unpinned.map((chat) => ({
      kind: 'row' as const,
      key: chat.id,
      chat,
      heading: headings.get(chat.id),
      drags: true,
    })),
    ...(archived.length > 0 ? [{ kind: 'done' as const, key: 'done' }] : []),
    ...(showArchived ? archived.map((chat) => ({ kind: 'row' as const, key: chat.id, chat })) : []),
  ]
}

/** Where a chat is in the list: its own row, or the Pinned block it's in. -1 when it isn't there. */
export function entryIndex(entries: Entry[], pinned: Chat[], id: string | null): number {
  if (id === null) return -1
  return entries.findIndex((e) => e.key === id || (e.kind === 'pinned' && pinned.some((c) => c.id === id)))
}

/** A guess at an entry's height before it's drawn and measured (the rows in Default and Compact). */
export function entryHeight(entry: Entry, compact: boolean, pinned: number): number {
  const row = compact ? 24 : 50
  switch (entry.kind) {
    case 'pin-here':
      return 54
    case 'pinned':
      return 24 + pinned * row + 17
    case 'done':
      return 40
    case 'row':
      return row + (entry.heading ? 31 : 0)
  }
}

/**
 * The row at the top of the list's view when it was last still: its key and its neighbours' (to
 * tell whether it's the one that moved), how far the view is scrolled past its start, and which
 * list it's in (a search or a filter is another).
 */
export interface Anchor {
  key: string
  before: string | null
  after: string | null
  past: number
  view: string
}

/** The anchor for the entry at `index`, `past` pixels from its start. */
export function anchorAt(entries: Entry[], index: number, past: number, view: string): Anchor | null {
  const entry = entries[index]
  if (!entry) return null
  return { key: entry.key, before: entries[index - 1]?.key ?? null, after: entries[index + 1]?.key ?? null, past, view }
}

/**
 * Which entry to hold the view to after the list changed, so what you see stays put: the anchored
 * row, unless it's the one that moved (to the top, with a reply: both its neighbours changed) or
 * went. Then the row after it comes to the top of the view, where the part of it you could see
 * began, so the rows below move up by what you saw of it, not its whole height. `pastHeading`:
 * the row itself, not the date heading it may have taken over, goes there. Null when neither is
 * there.
 */
export function heldEntry(
  entries: Entry[],
  keyIndex: Map<string, number>,
  held: Anchor,
): { index: number; past: number; pastHeading: boolean } | null {
  const at = keyIndex.get(held.key)
  if (at !== undefined) {
    const moved = (entries[at - 1]?.key ?? null) !== held.before && (entries[at + 1]?.key ?? null) !== held.after
    if (!moved) return { index: at, past: held.past, pastHeading: false }
  }
  const next = held.after === null ? undefined : keyIndex.get(held.after)
  return next === undefined ? null : { index: next, past: 0, pastHeading: true }
}

/**
 * The rows in `after` that weren't in `before`: chats that just came, which fade in. Rows that
 * only moved, Pinned and Done aren't among them.
 */
export function cameRows(before: Entry[], after: Entry[]): string[] {
  const had = new Set(before.map((entry) => entry.key))
  return after.filter((entry) => entry.kind === 'row' && !had.has(entry.key)).map((entry) => entry.key)
}
