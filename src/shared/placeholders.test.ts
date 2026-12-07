import { describe, expect, it } from 'vitest'
import { fillPlaceholders, placeholdersIn, today } from './placeholders'

const values = { clipboard: 'COPIED', date: 'Monday 7 December 2026' }

describe('placeholders', () => {
  it('fills the clipboard and the date', () => {
    expect(fillPlaceholders('On {{date}}: {{ clipboard }}', values)).toEqual({
      text: 'On Monday 7 December 2026: COPIED',
      selectionAt: null,
    })
  })

  it('fills the selection when there is one', () => {
    expect(fillPlaceholders('Translate {{selection}} into French', { ...values, selection: 'hi' }).text).toBe(
      'Translate hi into French',
    )
  })

  it('takes the selection out without one, and says where it was', () => {
    const filled = fillPlaceholders('{{date}}: translate {{selection}} into French. {{selection}}', values)
    expect(filled.text).toBe('Monday 7 December 2026: translate  into French. ')
    expect(filled.selectionAt).toBe('Monday 7 December 2026: translate '.length)
  })

  it('leaves placeholders inside what it fills in, and ones it doesn’t know', () => {
    expect(fillPlaceholders('{{clipboard}} {{language}}', { ...values, clipboard: '{{date}} $&' }).text).toBe(
      '{{date}} $& {{language}}',
    )
  })

  it('lists the placeholders a prompt has', () => {
    expect(placeholdersIn('Fix {{selection}} on {{ date }}')).toEqual(new Set(['selection', 'date']))
    expect(placeholdersIn('No placeholders, {{name}}')).toEqual(new Set())
  })

  it('writes the date out', () => {
    expect(today(new Date(2026, 11, 7))).toMatch(/2026/)
    expect(today(new Date(2026, 11, 7))).toMatch(/December|Dec|12/)
  })
})
