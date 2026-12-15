import type { LanguageModelV4CallOptions } from '@ai-sdk/provider'
import { describe, expect, it } from 'vitest'
import { APICallError, generateText, streamText, type ModelMessage } from 'ai'
import { PROMPTS } from '../prompts'
import { describeError } from '../errors'
import { transcript } from '../context/summariser'
import { exampleOf, MockModel, mockEffort, pickScenario, SCENARIOS } from './mock-model'

const model = new MockModel('mock', 0)

async function stream(prompt: string, withModel = model, messages?: ModelMessage[]) {
  const result = streamText({
    model: withModel,
    ...(messages ? { messages } : { prompt }),
    maxRetries: 0,
    onError: () => {},
  })
  let text = ''
  let reasoning = ''
  let error: unknown
  for await (const part of result.fullStream) {
    if (part.type === 'text-delta') text += part.text
    else if (part.type === 'reasoning-delta') reasoning += part.text
    else if (part.type === 'error') error = part.error
  }
  return { text, reasoning, error, finishReason: error ? undefined : await result.finishReason }
}

describe('MockModel', () => {
  it('lists the scenarios when the message names none', async () => {
    const { text, finishReason } = await stream('hello there')
    expect(text).toContain('You said: “hello there”')
    for (const name of Object.keys(SCENARIOS)) expect(text).toContain(`**${name}**`)
    expect(finishReason).toBe('stop')
  })

  it('thinks first when asked to', async () => {
    const { reasoning, text } = await stream('think about it')
    expect(reasoning).toContain('one step at a time')
    expect(text).toBe('Done thinking. Here is the answer.')
  })

  it('thinks without showing the thought, as OpenAI does, when think-hidden', async () => {
    const result = streamText({ model, prompt: 'think-hidden', maxRetries: 0 })
    const types = []
    for await (const part of result.fullStream) types.push(part.type)
    expect(types).toContain('reasoning-start')
    expect(types).not.toContain('reasoning-delta')
    expect(await result.text).toContain('only its time shows')
  })

  it('thinks at the level it’s sent,stepping Max down to High as a provider would', async () => {
    const result = streamText({ model, prompt: 'hello', reasoning: 'max', include: { requestBody: true } })
    let reasoning = ''
    for await (const part of result.fullStream) if (part.type === 'reasoning-delta') reasoning += part.text
    expect(reasoning).toContain('high effort')
    expect((await result.request).body).toEqual({ reasoning_effort: 'high' })
    expect(mockEffort('none')).toBe('none')
    expect(mockEffort('provider-default')).toBeUndefined()
    expect((await stream('hello')).reasoning).toBe('')
  })

  it('stops partway through a cut-off reply', async () => {
    const { text, finishReason } = await stream('cut-off please')
    expect(finishReason).toBe('length')
    expect(SCENARIOS['cut-off']!.text!.startsWith(text)).toBe(true)
    expect(text.length).toBeLessThan(SCENARIOS['cut-off']!.text!.length)
  })

  it('sends the rest of a cut-off reply when asked to continue', async () => {
    const { text: start } = await stream('cut-off please')
    const result = streamText({
      model,
      messages: [
        { role: 'user', content: 'cut-off please' },
        { role: 'assistant', content: start },
        { role: 'user', content: PROMPTS.continue },
      ],
      maxRetries: 0,
    })
    expect(start + (await result.text)).toBe(SCENARIOS['cut-off']!.text)
  })

  it('drops the first Continue of cut-off-drop partway, then finishes on the next', async () => {
    const full = SCENARIOS['cut-off-drop']!.text!
    const goOn = async (said: string) =>
      stream('', undefined, [
        { role: 'user', content: 'cut-off-drop please' },
        { role: 'assistant', content: said },
        { role: 'user', content: PROMPTS.continue },
      ])
    const { text: start } = await stream('cut-off-drop please')
    const first = await goOn(start)
    expect(first.error).toBeDefined()
    expect(first.text.length).toBeGreaterThan(0)
    const second = await goOn(start + first.text)
    expect(second.error).toBeUndefined()
    expect(start + first.text + second.text).toBe(full)
  })

  it('drops the connection after some words', async () => {
    const { text, error } = await stream('drop')
    expect(text.length).toBeGreaterThan(0)
    expect((error as Error).message).toBe('terminated')
  })

  it('fails like Anthropic does, before any words', async () => {
    const { text, error } = await stream('429')
    expect(text).toBe('')
    expect(APICallError.isInstance(error)).toBe(true)
    const apiError = error as APICallError
    expect(apiError.statusCode).toBe(429)
    expect(apiError.responseHeaders).toEqual({ 'retry-after': '4' })
    expect(JSON.parse(apiError.responseBody!).error.type).toBe('rate_limit_error')
    expect(describeError(error)).toBe('Rate limited by the provider. Wait a moment and retry.')
  })

  it('fails twice, then answers, when flaky', async () => {
    const flaky = new MockModel('mock', 0)
    const call = async () => {
      const result = streamText({ model: flaky, prompt: 'flaky', maxRetries: 0, onError: () => {} })
      let text = ''
      for await (const part of result.fullStream) if (part.type === 'text-delta') text += part.text
      return text
    }
    expect([await call(), await call()]).toEqual(['', ''])
    expect(await call()).toContain('Third time lucky')
  })

  it('refuses a chat too long for Mock Mini', async () => {
    const { error } = await stream('x'.repeat(12_100), new MockModel('mock-mini', 0))
    expect((error as Error).message).toContain('prompt is too long')
    const { text } = await stream('think ' + 'x'.repeat(11_000), new MockModel('mock-mini', 0))
    expect(text).toBe('Done thinking. Here is the answer.')
  })

  it('refuses an image sent to Mock Mini, which can’t see, as a real model would', async () => {
    const withImage: ModelMessage[] = [
      {
        role: 'user',
        content: [
          { type: 'file', data: new Uint8Array([1, 2, 3]), mediaType: 'image/png' },
          { type: 'text', text: 'hi' },
        ],
      },
    ]
    const { error } = await stream('', new MockModel('mock-mini', 0), withImage)
    expect((error as APICallError).statusCode).toBe(400)
    expect((error as Error).message).toContain('does not support image input')
    expect((await stream('', model, withImage)).error).toBeUndefined()
  })

  it('answers a structured request with an example that fits, except Mock Mini', async () => {
    const schema = {
      type: 'object',
      properties: {
        title: { type: 'string' },
        when: { type: 'string', format: 'date' },
        people: { type: 'array', items: { type: 'string' } },
      },
    }
    expect(exampleOf(schema)).toEqual({
      title: 'Example title',
      when: '2026-12-08',
      people: ['Example people 1', 'Example people 2'],
    })
    const options = {
      prompt: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
      responseFormat: { type: 'json', schema },
    } as LanguageModelV4CallOptions
    const read = async (m: MockModel) => {
      const { stream } = await m.doStream(options)
      let text = ''
      for await (const part of stream) if (part.type === 'text-delta') text += part.delta
      return text
    }
    expect(JSON.parse(await read(model))).toEqual(exampleOf(schema))
    expect(await read(new MockModel('mock-mini', 0))).toContain('This is the mock model')
  })

  it('says why a request was too long', async () => {
    const { error } = await stream('too-long')
    expect((error as APICallError).statusCode).toBe(400)
    expect((error as Error).message).toContain('prompt is too long')
  })

  it('stops when the run is stopped', async () => {
    const controller = new AbortController()
    const result = streamText({
      model: new MockModel('mock'),
      prompt: 'slow',
      abortSignal: controller.signal,
      onError: () => {},
    })
    let text = ''
    for await (const part of result.fullStream) {
      if (part.type === 'text-delta') {
        text += part.text
        controller.abort()
      }
    }
    expect(text).toBe('This ')
  })

  it('names chats after the scenario, quickly, even ones that fail', async () => {
    const { text } = await generateText({ model, instructions: PROMPTS.title, prompt: 'User: 429\n\nAssistant: ' })
    expect(text).toBe('Mock: 429')
  })

  it('says when the start of the chat reached it as a summary', async () => {
    const { text } = await generateText({
      model,
      instructions: `${PROMPTS.compacted}\n\n<summary>\nThey talked about ports.\n</summary>`,
      prompt: 'and now?',
    })
    expect(text).toContain('The start of this chat reached me as a summary: “They talked about ports.”')
  })

  it('writes a summary that says what it was given', async () => {
    const messages = [
      { role: 'user' as const, content: 'long story' },
      { role: 'assistant' as const, content: 'A reply.' },
      { role: 'user' as const, content: 'and then?' },
    ]
    const { text } = await generateText({
      model,
      instructions: PROMPTS.summary,
      prompt: transcript(messages, 'Earlier things.'),
    })
    expect(text).toBe(
      'Mock summary of 2 messages from the user and 1 reply. It builds on an earlier summary. ' +
        'The user started with “long story” and last said “and then?”.',
    )
  })

  it('asks for its tool when offered it, says so when not, and answers from what came back (9.1)', () => {
    const user = [{ role: 'user' as const, content: [{ type: 'text' as const, text: 'tool please' }] }]
    expect(pickScenario(user, ['look_up']).toolCall).toEqual({ toolName: 'look_up', input: { word: 'mangle' } })
    expect(pickScenario(user).text).toContain('gave me none')
    const after = (output: { type: 'text'; value: string } | { type: 'execution-denied'; reason?: string }) =>
      pickScenario([
        ...user,
        { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c', toolName: 'look_up', output }] },
      ]).text
    expect(after({ type: 'text', value: 'A word.' })).toBe('The dictionary says: A word.')
    expect(after({ type: 'execution-denied', reason: 'Not now.' })).toContain('Not now.')
  })

  it('searches on its side when its search is offered, and says so when it isn’t (9.4)', () => {
    const user = [{ role: 'user' as const, content: [{ type: 'text' as const, text: 'search otter facts' }] }]
    expect(pickScenario(user, ['web_search']).search).toBe('otter facts')
    expect(pickScenario(user).text).toContain('web search is off')
    const fetch = [{ role: 'user' as const, content: [{ type: 'text' as const, text: 'fetch https://example.org/a' }] }]
    expect(pickScenario(fetch, ['fetch_page']).toolCall).toEqual({
      toolName: 'fetch_page',
      input: { url: 'https://example.org/a' },
    })
  })
})
