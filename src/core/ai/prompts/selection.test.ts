import { describe, expect, it } from 'vitest'
import { SELECTION_ACTIONS } from '@shared/selection-actions'
import { isSelectionMessage, selectionInstruction, selectionMessage } from './selection'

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

  it('knows its own messages, so history can leave them out', () => {
    expect(isSelectionMessage(selectionMessage('Fix it.', 'teh cat\nsat'))).toBe(true)
    expect(isSelectionMessage(selectionMessage('', 'teh cat'))).toBe(true)
    expect(isSelectionMessage('What does <text> mean in XML?')).toBe(false)
  })
})
