/**
 * Picking several chats in the sidebar (11.8), as Finder picks files. `shown` is the sidebar's
 * rows in order; `current` is the chat on screen, which counts as picked when you start.
 */
export interface ChatSelection {
  ids: string[]
  /** Where a ⇧-click's run starts: the chat last ⌘-clicked. */
  anchor: string | null
}

export const NO_SELECTION: ChatSelection = { ids: [], anchor: null }

/** ⌘-click: adds the chat, or takes it out. The first adds the chat on screen too. */
export function toggleChat(
  selection: ChatSelection,
  shown: string[],
  id: string,
  current: string | null,
): ChatSelection {
  const start =
    selection.ids.length > 0 ? selection.ids : current && current !== id && shown.includes(current) ? [current] : []
  const ids = start.includes(id) ? start.filter((c) => c !== id) : [...start, id]
  return { ids: inOrder(ids, shown), anchor: id }
}

/** ⇧-click: the run of rows from the anchor (else the chat on screen) to this one. */
export function selectRun(
  selection: ChatSelection,
  shown: string[],
  id: string,
  current: string | null,
): ChatSelection {
  const from = [selection.anchor, current].find((c) => c && shown.includes(c)) ?? id
  const at = shown.indexOf(id)
  const start = shown.indexOf(from)
  if (at === -1 || start === -1) return selection
  return { ids: shown.slice(Math.min(at, start), Math.max(at, start) + 1), anchor: from }
}

/** The picked chats that are still in `shown`, in its order. */
export const inOrder = (ids: string[], shown: string[]): string[] => shown.filter((c) => ids.includes(c))
