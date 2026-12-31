import type { LanguageModelV4CallOptions, LanguageModelV4Prompt, LanguageModelV4StreamPart } from '@ai-sdk/provider'
import { streamText, tool } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { answeredOnly, askAside, callFor, RequestsInFlight, readAnswer, sideQuestionCall } from './side-question'

const usage = {
  inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 0, text: 0, reasoning: 0 },
}
const finish: LanguageModelV4StreamPart = { type: 'finish', finishReason: { unified: 'stop', raw: 'end_turn' }, usage }
const streamOf = (parts: LanguageModelV4StreamPart[]): ReadableStream<LanguageModelV4StreamPart> =>
  new ReadableStream({
    start(controller) {
      for (const part of parts) controller.enqueue(part)
      controller.close()
    },
  })
const text = (t: string): LanguageModelV4StreamPart[] => [
  { type: 'text-start', id: 't' },
  { type: 'text-delta', id: 't', delta: t },
  { type: 'text-end', id: 't' },
]
const model = (parts: LanguageModelV4StreamPart[] = [...text('Hi.'), finish]) =>
  new MockLanguageModelV4({ doStream: async () => ({ stream: streamOf(parts) }) })
const ref = { providerId: 'anthropic', modelId: 'claude-sonnet' }
const user = (t: string) => ({ role: 'user' as const, content: [{ type: 'text' as const, text: t }] })

describe('answeredOnly', () => {
  it('cuts the prompt before a tool call still waiting on its result', () => {
    const prompt: LanguageModelV4Prompt = [
      { role: 'system', content: 'Be brief.' },
      user('Read the file'),
      { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'a', toolName: 'read', input: {} }] },
      {
        role: 'tool',
        content: [{ type: 'tool-result', toolCallId: 'a', toolName: 'read', output: { type: 'text', value: 'x' } }],
      },
      { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'b', toolName: 'read', input: {} }] },
    ]
    expect(answeredOnly(prompt)).toEqual(prompt.slice(0, 4))
  })

  it('keeps a provider’s own call, which has its result already', () => {
    const prompt: LanguageModelV4Prompt = [
      user('Search'),
      {
        role: 'assistant',
        content: [{ type: 'tool-call', toolCallId: 's', toolName: 'web_search', input: {}, providerExecuted: true }],
      },
    ]
    expect(answeredOnly(prompt)).toEqual(prompt)
  })
})

describe('sideQuestionCall', () => {
  it('is the request with the question after it, everything else the same but a reply’s shape', () => {
    const call = {
      prompt: [user('Hello')],
      tools: [],
      toolChoice: { type: 'auto' },
      reasoning: 'high',
      responseFormat: { type: 'json' },
    } as LanguageModelV4CallOptions
    const asked = sideQuestionCall(call, '  what did we pick?  ')
    expect(asked).not.toHaveProperty('responseFormat')
    expect(call.responseFormat).toEqual({ type: 'json' })
    expect(asked.tools).toBe(call.tools)
    expect(asked.toolChoice).toBe(call.toolChoice)
    expect(asked.reasoning).toBe('high')
    expect(asked.prompt.slice(0, 1)).toEqual(call.prompt)
    const last = asked.prompt.at(-1)!
    expect(last.role).toBe('user')
    expect(JSON.stringify(last.content)).toMatch(/side question[\s\S]*what did we pick\?"/)
  })
})

describe('readAnswer', () => {
  it('hears the text as it grows', async () => {
    const heard: string[] = []
    const answer = await readAnswer(
      streamOf([...text('One '), ...text('two.'), finish]),
      (t) => heard.push(t),
      () => {},
    )
    expect(answer).toEqual({ text: 'One two.', wantedTool: false })
    expect(heard).toEqual(['One ', 'One two.'])
  })

  it('ends at a tool pockagent would have to run, but not at a provider’s own', async () => {
    let stopped = false
    const parts: LanguageModelV4StreamPart[] = [
      ...text('Let me look.'),
      { type: 'tool-call', toolCallId: 's', toolName: 'web_search', input: '{}', providerExecuted: true },
      { type: 'tool-input-start', id: 'r', toolName: 'read_file' },
      ...text('never'),
    ]
    const answer = await readAnswer(
      streamOf(parts),
      () => {},
      () => (stopped = true),
    )
    expect(answer).toEqual({ text: 'Let me look.', wantedTool: true })
    expect(stopped).toBe(true)
  })

  it('throws an error part', async () => {
    await expect(
      readAnswer(
        streamOf([{ type: 'error', error: new Error('Overloaded') }]),
        () => {},
        () => {},
      ),
    ).rejects.toThrow('Overloaded')
  })
})

describe('RequestsInFlight', () => {
  it('keeps each chat’s call in flight on each model, without its signal', async () => {
    const last = new RequestsInFlight()
    const wrapped = last.wrap(model(), 'chat', ref)
    await streamText({ model: wrapped, prompt: 'First', abortSignal: new AbortController().signal }).consumeStream()
    await streamText({ model: wrapped, prompt: 'Second' }).consumeStream()
    const call = last.get('chat', ref)!
    expect(JSON.stringify(call.prompt)).toContain('Second')
    expect(call.abortSignal).toBeUndefined()
    const other = { ...ref, modelId: 'claude-haiku' }
    expect(last.get('chat', other)).toBeNull()
    await streamText({ model: last.wrap(model(), 'chat', other), prompt: 'Side by side' }).consumeStream()
    // A reply ending forgets its model's; a chat deleted, all of them.
    last.forget('chat', ref)
    expect(last.get('chat', ref)).toBeNull()
    expect(last.get('chat', other)).not.toBeNull()
    last.forget('chat')
    expect(last.get('chat', other)).toBeNull()
  })

  it('keeps only the last few chats’, in case one isn’t forgotten', async () => {
    const last = new RequestsInFlight()
    for (const chat of ['a', 'b', 'c', 'd', 'e'])
      await streamText({ model: last.wrap(model(), chat, ref), prompt: chat }).consumeStream()
    expect(last.get('a', ref)).toBeNull()
    expect(last.get('e', ref)).not.toBeNull()
  })
})

describe('callFor', () => {
  it('is the call a reply’s first step makes, tools included, without sending it', async () => {
    const inner = model()
    const call = await callFor(
      inner,
      { instructions: 'Be brief.', messages: [{ role: 'user', content: 'Hello' }] } as never,
      { read_file: tool({ description: 'Reads a file', inputSchema: z.object({ path: z.string() }) }) },
      'high',
    )
    expect(inner.doStreamCalls).toHaveLength(0)
    expect(call.prompt[0]).toEqual({ role: 'system', content: 'Be brief.' })
    expect(call.tools?.map((t) => t.name)).toEqual(['read_file'])
    expect(call.reasoning).toBe('high')
  })
})

describe('askAside', () => {
  it('sends the last request with the question, and answers', async () => {
    const inner = model([...text('PostgreSQL.'), finish])
    const answer = await askAside(
      inner,
      { prompt: [user('Which database?')] },
      'remind me?',
      new AbortController().signal,
      () => {},
    )
    expect(answer.text).toBe('PostgreSQL.')
    expect(inner.doStreamCalls[0]!.prompt).toHaveLength(2)
  })
})
