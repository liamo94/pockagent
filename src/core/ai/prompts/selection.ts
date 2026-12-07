import { fillPlaceholders, placeholdersIn } from '@shared/placeholders'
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
  return `${instruction.trim()}\n\n${tagged(text)}`
}

const tagged = (text: string): string => `<text>\n${text}\n</text>`

/**
 * The message for a saved prompt run on selected text, with its placeholders filled in
 * (shared/placeholders.ts). The text goes where `{{selection}}` is, still in tags, or after the
 * prompt's text without one.
 */
export function savedPromptMessage(prompt: string, text: string, values: { clipboard: string; date: string }): string {
  if (!placeholdersIn(prompt).has('selection')) return selectionMessage(fillPlaceholders(prompt, values).text, text)
  return fillPlaceholders(prompt, { ...values, selection: tagged(text) }).text.trim()
}

/**
 * Whether `text` is a message selectionMessage or savedPromptMessage wrote, which ↑ in the
 * composer leaves out: the text in tags, each on lines of their own.
 */
export const isSelectionMessage = (text: string): boolean => /(^|\s)<text>\n[\s\S]*\n<\/text>(\s|$)/.test(text)
