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
 * opened, its chats.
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
      return 32
    case 'row':
      return row + (entry.heading ? 31 : 0)
  }
}
