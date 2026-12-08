/**
 * What you opened in messages: a thought, a tool call, a summary. The UI keeps it in its store
 * rather than in each fold, because the message list drops a message scrolled far away and draws
 * it again when it comes back (MessageList), which would fold everything in it again. Kept for
 * the whole session, for every chat: a few bytes for each fold you open.
 */
export type OpenFolds = Readonly<Record<string, true>>

/**
 * Names one fold: a message's part by its index (a thought or a tool call), or the message itself
 * with no `part` (a summary). A regenerated reply is a new message, so it starts folded.
 */
export const foldKey = (messageId: string, part?: number | string): string =>
  part === undefined ? messageId : `${messageId}#${part}`

/** `folds` with `key` open or closed. Closed folds are left out, so the record only holds open ones. */
export function setFold(folds: OpenFolds, key: string, open: boolean): OpenFolds {
  if (open === key in folds) return folds
  if (open) return { ...folds, [key]: true }
  return Object.fromEntries(Object.entries(folds).filter(([k]) => k !== key))
}
