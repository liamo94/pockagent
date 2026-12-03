import { describe, expect, it } from 'vitest'
import { estimateTokens, IMAGE_TOKENS } from './estimate-tokens'

describe('estimateTokens', () => {
  it('counts about four characters a token, plus a little per message', () => {
    expect(estimateTokens({ instructions: undefined, messages: [{ role: 'user', content: 'x'.repeat(400) }] })).toBe(
      4 + 100,
    )
    expect(
      estimateTokens({
        instructions: 'Be brief.', // 9 characters: 3 tokens
        messages: [
          { role: 'user', content: 'Hi' },
          { role: 'assistant', content: [{ type: 'text', text: 'Hello there!' }] },
        ],
      }),
    ).toBe(4 + 3 + (4 + 1) + (4 + 3))
  })

  it('counts every image as a full-size one', () => {
    const image = { type: 'file' as const, data: new Uint8Array(500_000), mediaType: 'image/png' }
    const context = { instructions: undefined, messages: [{ role: 'user' as const, content: [image, image] }] }
    expect(estimateTokens(context)).toBe(4 + 2 * IMAGE_TOKENS)
  })

  it('counts other files by their contents', () => {
    const file = { type: 'file' as const, data: new TextEncoder().encode('a'.repeat(80)), mediaType: 'text/plain' }
    expect(estimateTokens({ instructions: undefined, messages: [{ role: 'user', content: [file] }] })).toBe(4 + 20)
  })

  it('counts tool calls and their results as the JSON the model sees', () => {
    const input = { city: 'Paris' } // "weather" + {"city":"Paris"}: 23 characters
    const tokens = estimateTokens({
      instructions: undefined,
      messages: [
        { role: 'assistant', content: [{ type: 'tool-call', toolCallId: '1', toolName: 'weather', input }] },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: '1',
              toolName: 'weather',
              output: { type: 'text', value: 'Sunny' }, // {"type":"text","value":"Sunny"}: 31
            },
          ],
        },
      ],
    })
    expect(tokens).toBe(4 + 6 + (4 + 8))
  })
})
