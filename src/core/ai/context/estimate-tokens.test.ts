import { describe, expect, it } from 'vitest'
import { PDF_PAGE_TOKENS } from '@shared/token-estimate'
import { estimateBreakdown, estimateRequest, estimateTokens, IMAGE_TOKENS } from './estimate-tokens'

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

  it('counts an image at what buildContext noted for a model that prices them its own way (9.23)', () => {
    const image = {
      type: 'file' as const,
      data: new Uint8Array(500_000),
      mediaType: 'image/png',
      providerOptions: { pockagent: { imageTokens: 160 } },
    }
    expect(estimateTokens({ instructions: undefined, messages: [{ role: 'user', content: [image] }] })).toBe(4 + 160)
  })

  it('counts a PDF sent as a file by its pages, the way buildContext notes them', () => {
    const pdf = {
      type: 'file' as const,
      data: new Uint8Array(2_000_000),
      mediaType: 'application/pdf',
      providerOptions: { pockagent: { pages: 3 } },
    }
    expect(estimateTokens({ instructions: undefined, messages: [{ role: 'user', content: [pdf] }] })).toBe(
      4 + 3 * PDF_PAGE_TOKENS,
    )
    const unmarked = { ...pdf, providerOptions: undefined }
    expect(estimateTokens({ instructions: undefined, messages: [{ role: 'user', content: [unmarked] }] })).toBe(
      4 + PDF_PAGE_TOKENS,
    )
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

describe('estimateBreakdown', () => {
  it('splits the tokens by kind, and they add up to the estimate', () => {
    const context = {
      instructions: 'Be brief.',
      messages: [
        {
          role: 'user' as const,
          content: [
            { type: 'file' as const, data: new Uint8Array(10), mediaType: 'image/png' },
            { type: 'text' as const, text: '<file name="a.md">\nhi\n</file>' }, // 29 characters: 8 tokens
            { type: 'text' as const, text: 'What are these?' }, // 15: 4
          ],
        },
        {
          role: 'assistant' as const,
          content: [
            { type: 'text' as const, text: 'Let me look.' }, // 12: 3
            { type: 'tool-call' as const, toolCallId: '1', toolName: 'look', input: {} }, // look{}: 2
          ],
        },
        {
          role: 'tool' as const,
          content: [
            {
              type: 'tool-result' as const,
              toolCallId: '1',
              toolName: 'look',
              output: { type: 'text' as const, value: 'ok' }, // {"type":"text","value":"ok"}: 7
            },
          ],
        },
      ],
    }
    const breakdown = estimateBreakdown(context)
    expect(breakdown).toEqual({
      instructions: 4 + 3,
      user: 4 + 4,
      assistant: 4 + 3,
      tools: 2 + (4 + 7),
      attachments: IMAGE_TOKENS + 8,
    })
    expect(estimateTokens(context)).toBe(Object.values(breakdown).reduce((a, b) => a + b, 0))
  })
})

describe('estimateRequest', () => {
  it('estimates a request as the provider gets it, tool definitions included', () => {
    const tools = [{ type: 'function', name: 'look', inputSchema: {} }]
    const prompt = [
      { role: 'system' as const, content: 'Be brief.' }, // 3, plus 4 of wrapping
      {
        role: 'user' as const,
        content: [
          { type: 'text' as const, text: 'What is this?' }, // 4
          { type: 'file' as const, data: { type: 'data' as const, data: new Uint8Array(10) }, mediaType: 'image' },
          // 80 characters of text, sent as a file: 20.
          { type: 'file' as const, data: { type: 'text' as const, text: 'a'.repeat(80) }, mediaType: 'text/plain' },
        ],
      },
    ]
    expect(estimateRequest(prompt)).toBe(7 + 4 + 4 + IMAGE_TOKENS + 20)
    expect(estimateRequest(prompt, tools)).toBe(
      7 + 4 + 4 + IMAGE_TOKENS + 20 + Math.ceil(JSON.stringify(tools).length / 4),
    )
  })
})
