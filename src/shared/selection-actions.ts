import { oneLine } from './format'

/**
 * Act on selected text: select text in any app, press the shortcut, pick what to do with it.
 * The picked action and the text go to a new chat as one message, and the reply can replace the
 * selection (paste back). See docs/concepts/prompts.md.
 */

export type SelectionActionId = 'rewrite' | 'fix-grammar' | 'translate' | 'explain'

export interface SelectionAction {
  id: SelectionActionId
  title: (options: { translateTo: string }) => string
  /** What the model is asked to do. Ones that replace ask for the new text alone, so it can be pasted. */
  instruction: (options: { translateTo: string }) => string
  /** Its reply is meant to replace the selection, so ↩ pastes it back. */
  replaces: boolean
}

const ONLY = 'Reply with only that text: no introduction, notes or quotation marks.'

export const SELECTION_ACTIONS: SelectionAction[] = [
  {
    id: 'rewrite',
    title: () => 'Rewrite',
    instruction: () =>
      `Rewrite the text below so it reads better: clearer and more natural, with the same meaning, tone and language. ${ONLY}`,
    replaces: true,
  },
  {
    id: 'fix-grammar',
    title: () => 'Fix spelling and grammar',
    instruction: () => `Fix the spelling, grammar and punctuation of the text below, and change nothing else. ${ONLY}`,
    replaces: true,
  },
  {
    id: 'translate',
    title: ({ translateTo }) => `Translate into ${translateTo}`,
    instruction: ({ translateTo }) => `Translate the text below into ${translateTo}. ${ONLY}`,
    replaces: true,
  },
  {
    id: 'explain',
    title: () => 'Explain',
    instruction: () => 'Explain the text below: what it means, and anything a reader would need to know to follow it.',
    replaces: false,
  },
]

/**
 * The message for an action or saved prompt: the instruction, then the text in tags, so the model
 * can tell what to do from what to do it to, even when the text reads like instructions itself.
 */
export function selectionMessage(instruction: string, text: string): string {
  return `${instruction.trim()}\n\n<text>\n${text}\n</text>`
}

/** Whether `text` is a message selectionMessage wrote, which ↑ in the composer leaves out. */
export const isSelectionMessage = (text: string): boolean => /(^|\n\n)<text>\n[\s\S]*\n<\/text>$/.test(text)

/** A short look at the selection, for the picker. */
export function selectionPreview(text: string, max = 80): string {
  const flat = oneLine(text)
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}
