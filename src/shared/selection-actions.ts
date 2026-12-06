import { oneLine } from './format'

/**
 * Act on selected text: select text in any app, press the shortcut, pick what to do with it.
 * The picked action and the text go to a new chat as one message, and the reply can replace the
 * selection (paste back). Main writes that message, from the instructions in core/ai/prompts/.
 * See docs/concepts/prompts.md.
 */

export type SelectionActionId = 'rewrite' | 'fix-grammar' | 'translate' | 'explain'

export interface SelectionAction {
  id: SelectionActionId
  title: (options: { translateTo: string }) => string
  /** Its reply is meant to replace the selection, so ↩ pastes it back. */
  replaces: boolean
}

export const SELECTION_ACTIONS: SelectionAction[] = [
  { id: 'rewrite', title: () => 'Rewrite', replaces: true },
  { id: 'fix-grammar', title: () => 'Fix spelling and grammar', replaces: true },
  { id: 'translate', title: ({ translateTo }) => `Translate into ${translateTo}`, replaces: true },
  { id: 'explain', title: () => 'Explain', replaces: false },
]

/** What to do with the selection: a built-in action, or a saved prompt by its ID. */
export type SelectionChoice = { kind: 'action'; action: SelectionActionId } | { kind: 'prompt'; promptId: string }

/** A short look at the selection, for the picker. */
export function selectionPreview(text: string, max = 80): string {
  const flat = oneLine(text)
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}
