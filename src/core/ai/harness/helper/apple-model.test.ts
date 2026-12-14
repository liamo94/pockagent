import type { JSONSchema7 } from '@ai-sdk/provider'
import { generateText, jsonSchema, Output, streamText, type ModelMessage } from 'ai'
import { describe, expect, it, vi } from 'vitest'
import { classifyError, KnownError } from '../../errors'
import { appleRequest, AppleModel } from './apple-model'
import type { HelperLine, RunHelper } from './helper'

const chat: ModelMessage[] = [
  { role: 'user', content: 'Hi' },
  { role: 'assistant', content: 'Hello!' },
  {
    role: 'user',
    content: [
      { type: 'file', data: new Uint8Array([37, 80, 68, 70]), mediaType: 'application/pdf', filename: 'notes.pdf' },
      { type: 'text', text: 'Summarise my notes' },
    ],
  },
]

/** A helper that writes these lines, and keeps what it was asked. */
function helper(lines: Record<string, unknown>[], fail?: Error) {
  const asked: unknown[] = []
  const run: RunHelper = async function* (command, request) {
    asked.push({ command, request })
    for (const line of lines) yield line as HelperLine
    if (fail) throw fail
  }
  return { run: vi.fn(run), asked }
}

const reply = [
  { type: 'start', contextSize: 8192, inputTokens: 40 },
  { type: 'delta', text: 'Your notes ' },
  { type: 'delta', text: 'say hi.' },
  { type: 'done', outputTokens: 5 },
]

describe('AppleModel', () => {
  it('sends the chat as its turns, and streams the reply with the counts the framework gave', async () => {
    const { run, asked } = helper(reply)
    const result = streamText({
      model: new AppleModel('on-device', run),
      instructions: 'Be brief.',
      messages: chat,
      maxOutputTokens: 100,
    })
    const deltas: string[] = []
    for await (const delta of result.textStream) deltas.push(delta)
    expect(deltas).toEqual(['Your notes ', 'say hi.'])
    expect((await result.usage).inputTokens).toBe(40)
    expect((await result.usage).outputTokens).toBe(5)
    expect(asked).toEqual([
      {
        command: 'respond',
        request: {
          instructions: 'Be brief.',
          turns: [
            { role: 'user', text: 'Hi' },
            { role: 'assistant', text: 'Hello!' },
            { role: 'user', text: '[notes.pdf can’t be sent to Apple Intelligence]\nSummarise my notes' },
          ],
          maxTokens: 100,
          temperature: null,
          schema: null,
        },
      },
    ])
  })

  it('sends your images before the text of their turn, as base64, and names other files (9.23)', () => {
    const png = new Uint8Array([137, 80, 78, 71])
    const request = appleRequest({
      prompt: [
        {
          role: 'user',
          content: [
            { type: 'file', data: { type: 'data', data: png }, mediaType: 'image/png', filename: 'a.png' },
            { type: 'file', data: { type: 'data', data: 'R0lG' }, mediaType: 'image/gif' },
            { type: 'text', text: 'What are these?' },
          ],
        },
      ],
    } as never)
    expect(request.turns).toEqual([{ role: 'user', text: 'What are these?', images: ['iVBORw==', 'R0lG'] }])
  })

  it('says a reply that reached the longest reply was cut off', async () => {
    const { run } = helper(reply)
    const { finishReason } = await generateText({
      model: new AppleModel('on-device', run),
      prompt: 'Hi',
      maxOutputTokens: 5,
    })
    expect(finishReason).toBe('length')
  })

  it('holds a reply shape to its schema', async () => {
    const { run, asked } = helper([
      { type: 'start', contextSize: 8192 },
      { type: 'delta', text: '{"legs": 4}' },
      { type: 'done' },
    ])
    const schema: JSONSchema7 = { type: 'object', properties: { legs: { type: 'integer' } }, required: ['legs'] }
    const { output } = await generateText({
      model: new AppleModel('on-device', run),
      prompt: 'A cat',
      output: Output.object({ schema: jsonSchema(schema) }),
    })
    expect(output).toEqual({ legs: 4 })
    expect((asked[0] as { request: { schema: unknown } }).request.schema).toMatchObject(schema)
  })

  it('fails the call when the model can’t start, as its kind', async () => {
    const { run } = helper([], new KnownError('too-long', 'This chat is too long for Apple Intelligence.'))
    const error = await generateText({ model: new AppleModel('on-device', run), prompt: 'Hi', maxRetries: 0 }).catch(
      (e: unknown) => e,
    )
    expect(classifyError(error).kind).toBe('too-long')
  })

  it('asks for the rest of a cut-off reply with a message of yours', () => {
    const request = appleRequest({
      prompt: [
        { role: 'user', content: [{ type: 'text', text: 'Count to 100' }] },
        { role: 'assistant', content: [{ type: 'text', text: '1, 2, 3' }] },
      ],
    })
    expect(request.turns.at(-1)).toEqual({ role: 'user', text: 'Carry on from exactly where your last reply stopped.' })
  })
})
