import { describe, expect, it } from 'vitest'
import { SELECTION_ACTIONS, selectionPreview } from './selection-actions'

describe('selection actions', () => {
  it('names translate after the language you chose', () => {
    const translate = SELECTION_ACTIONS.find((a) => a.id === 'translate')!
    expect(translate.title({ translateTo: 'French' })).toBe('Translate into French')
  })

  it('previews the selection on one line, cut short', () => {
    expect(selectionPreview('  one\n two  ')).toBe('one two')
    expect(selectionPreview('abcdefghij', 5)).toBe('abcd…')
  })
})
