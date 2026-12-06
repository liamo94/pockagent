/**
 * ↑ and ↓ in the composer go through what you've sent before, across chats, like a shell's
 * history. ↑ starts from an empty composer, and browsing goes on while the composer still holds
 * the message it put there. Type into it and it's an ordinary draft again.
 */

export type HistoryStep = 'older' | 'newer'

export interface HistoryBrowse {
  /** What you've sent, newest first (api.messages.history). */
  entries: string[]
  /** The entry in the composer. */
  index: number
}

/** Whether the composer shows the entry ↑ or ↓ put there, untouched. */
export const isBrowsing = (browse: HistoryBrowse | null, text: string): browse is HistoryBrowse =>
  !!browse && browse.entries[browse.index] === text

/**
 * Whether ↑ or ↓ goes through history rather than moving the caret: ↑ in an empty composer, and
 * while browsing, ↑ on the first line and ↓ on the last, so a recalled message with several lines
 * can still be moved around in.
 */
export function takesArrow(
  step: HistoryStep,
  text: string,
  selection: { start: number; end: number },
  browse: HistoryBrowse | null,
): boolean {
  if (selection.start !== selection.end) return false
  if (step === 'older' && text === '') return true
  if (!isBrowsing(browse, text)) return false
  return step === 'older' ? !text.slice(0, selection.start).includes('\n') : !text.slice(selection.end).includes('\n')
}

/** One step through history. ↑ stops at the oldest; ↓ past the newest gives null, an empty composer. */
export function stepHistory(browse: HistoryBrowse, step: HistoryStep): HistoryBrowse | null {
  if (step === 'newer') return browse.index === 0 ? null : { ...browse, index: browse.index - 1 }
  return { ...browse, index: Math.min(browse.index + 1, browse.entries.length - 1) }
}
