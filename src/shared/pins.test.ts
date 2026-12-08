import { describe, expect, it } from 'vitest'
import { pinName, pinTokens } from './pins'

describe('pinName', () => {
  it('names a pin after its message’s first line, as plain text', () => {
    expect(pinName({ role: 'assistant', parts: [{ type: 'text', text: '## The plan\n\n1. Ship it' }] })).toBe(
      'The plan',
    )
    expect(pinName({ role: 'user', parts: [{ type: 'text', text: 'x'.repeat(60) }] })).toBe(`${'x'.repeat(39)}…`)
  })

  it('says what it is when the message has no text', () => {
    expect(pinName({ role: 'user', parts: [] })).toBe('Your message')
    expect(pinName({ role: 'assistant', parts: [] })).toBe('Reply')
  })
})

describe('pinTokens', () => {
  it('counts the pin as it’s sent, tags and all', () => {
    expect(pinTokens({ name: 'a', text: 'b'.repeat(400) })).toBeGreaterThan(100)
  })
})
