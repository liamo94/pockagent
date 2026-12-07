import { describe, expect, it } from 'vitest'
import { SELECTION_ACTIONS } from '@shared/selection-actions'
import { isSelectionMessage, savedPromptMessage, selectionInstruction, selectionMessage } from './selection'

describe('selection prompts', () => {
  it('asks for the new text alone when the reply replaces the selection', () => {
    for (const action of SELECTION_ACTIONS.filter((a) => a.replaces)) {
      expect(selectionInstruction(action.id, 'French')).toContain('Reply with only that text')
    }
    expect(SELECTION_ACTIONS.find((a) => a.id === 'explain')!.replaces).toBe(false)
    expect(selectionInstruction('explain', 'French')).not.toContain('Reply with only')
  })

  it('translates into the language you chose', () => {
    expect(selectionInstruction('translate', 'French')).toContain('into French.')
    expect(selectionInstruction('translate', 'French')).not.toContain('{{')
  })

  it('puts the text after the instruction, in tags', () => {
    expect(selectionMessage('  Fix it. ', 'teh cat\nsat')).toBe('Fix it.\n\n<text>\nteh cat\nsat\n</text>')
  })

  it('puts the text where a saved prompt’s {{selection}} is, in tags', () => {
    const values = { clipboard: '', date: 'today' }
    expect(savedPromptMessage('Translate {{selection}} into French ({{date}}).', 'hi', values)).toBe(
      'Translate <text>\nhi\n</text> into French (today).',
    )
    expect(savedPromptMessage('Fix it ({{date}}).', 'hi', values)).toBe('Fix it (today).\n\n<text>\nhi\n</text>')
    // What you selected isn't read for placeholders.
    expect(savedPromptMessage('Fix {{selection}}', '{{date}}', values)).toBe('Fix <text>\n{{date}}\n</text>')
  })

  it('knows its own messages, so history can leave them out', () => {
    expect(isSelectionMessage(selectionMessage('Fix it.', 'teh cat\nsat'))).toBe(true)
    expect(isSelectionMessage(selectionMessage('', 'teh cat'))).toBe(true)
    expect(isSelectionMessage(savedPromptMessage('Fix {{selection}} now', 'x', { clipboard: '', date: '' }))).toBe(true)
    expect(isSelectionMessage('What does <text> mean in XML?')).toBe(false)
    // The trade-off for finding the text anywhere: a message with a <text> element on lines of its
    // own is taken for one, and left out of ↑'s history too (docs/DECISIONS.md).
    expect(isSelectionMessage('Why is this blank?\n<svg>\n<text>\nHi\n</text>\n</svg>')).toBe(true)
  })
})
