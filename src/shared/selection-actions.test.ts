import { describe, expect, it } from 'vitest'
import { isSelectionMessage, SELECTION_ACTIONS, selectionMessage, selectionPreview } from './selection-actions'

describe('selection actions', () => {
  const options = { translateTo: 'French' }

  it('asks for the new text alone when the reply replaces the selection', () => {
    for (const action of SELECTION_ACTIONS.filter((a) => a.replaces)) {
      expect(action.instruction(options)).toContain('Reply with only that text')
    }
    const explain = SELECTION_ACTIONS.find((a) => a.id === 'explain')!
    expect(explain.replaces).toBe(false)
    expect(explain.instruction(options)).not.toContain('Reply with only')
  })

  it('translates into the language you chose', () => {
    const translate = SELECTION_ACTIONS.find((a) => a.id === 'translate')!
    expect(translate.title(options)).toBe('Translate into French')
    expect(translate.instruction(options)).toContain('into French')
  })

  it('puts the text after the instruction, in tags', () => {
    expect(selectionMessage('  Fix it. ', 'teh cat\nsat')).toBe('Fix it.\n\n<text>\nteh cat\nsat\n</text>')
  })

  it('knows its own messages, so history can leave them out', () => {
    expect(isSelectionMessage(selectionMessage('Fix it.', 'teh cat\nsat'))).toBe(true)
    expect(isSelectionMessage(selectionMessage('', 'teh cat'))).toBe(true)
    expect(isSelectionMessage('What does <text> mean in XML?')).toBe(false)
  })

  it('previews the selection on one line, cut short', () => {
    expect(selectionPreview('  one\n two  ')).toBe('one two')
    expect(selectionPreview('abcdefghij', 5)).toBe('abcd…')
  })
})
