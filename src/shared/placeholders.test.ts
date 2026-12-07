import { describe, expect, it } from 'vitest'
import { fillInComposer, fillPlaceholders, placeholdersIn, today } from './placeholders'

const values = { clipboard: 'COPIED', date: 'Monday 7 December 2026' }

describe('placeholders', () => {
  it('fills the clipboard and the date', () => {
    expect(fillPlaceholders('On {{date}}: {{ clipboard }}', values)).toEqual({
      text: 'On Monday 7 December 2026: COPIED',
      selectionAt: null,
    })
  })

  it('fills the selection when there is one', () => {
    expect(fillPlaceholders('Translate {{selection}} into French', { ...values, selection: 'hi' })).toEqual({
      text: 'Translate hi into French',
      selectionAt: 'Translate '.length,
    })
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

  it('puts what’s in the composer where {{selection}} is, with the caret after it', () => {
    const prompt = 'Translate {{selection}} into French ({{clipboard}})'
    expect(fillInComposer(prompt, 'bonjour', values)).toEqual({
      text: 'Translate bonjour into French (COPIED)',
      caret: 'Translate bonjour'.length,
    })
    // An empty composer leaves the gap, with the caret in it.
    expect(fillInComposer(prompt, '', values)).toEqual({
      text: 'Translate  into French (COPIED)',
      caret: 'Translate '.length,
    })
    // Without {{selection}}, the prompt goes first and the caret at the end.
    expect(fillInComposer('Review on {{date}}.', 'my code', values)).toEqual({
      text: 'Review on Monday 7 December 2026.\n\nmy code',
      caret: null,
    })
    // What you typed isn't read for placeholders.
    expect(fillInComposer('Fix {{selection}}', '{{date}}', values).text).toBe('Fix {{date}}')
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
