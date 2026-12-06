import type { SelectionActionId } from '@shared/selection-actions'
import { PROMPTS } from '.'

/** What a built-in action asks the model to do, in the language you translate into. */
export const selectionInstruction = (action: SelectionActionId, translateTo: string): string =>
  PROMPTS.selection[action].replaceAll('{{language}}', translateTo)

/**
 * The message for an action or saved prompt: the instruction, then the text in tags, so the model
 * can tell what to do from what to do it to, even when the text reads like instructions itself.
 * See docs/concepts/prompts.md.
 */
export function selectionMessage(instruction: string, text: string): string {
  return `${instruction.trim()}\n\n<text>\n${text}\n</text>`
}

/** Whether `text` is a message selectionMessage wrote, which ↑ in the composer leaves out. */
export const isSelectionMessage = (text: string): boolean => /(^|\n\n)<text>\n[\s\S]*\n<\/text>$/.test(text)
