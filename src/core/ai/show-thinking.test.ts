import type { LanguageModelV4 } from '@ai-sdk/provider'
import { generateText } from 'ai'
import { describe, expect, it } from 'vitest'
import type { ReasoningLevel, RequestLabel } from '@shared/types'
import type { ApiKeyProvider } from './models/definition'
import { anthropic, thinksByDefault } from './models/providers/anthropic'
import { gemini } from './models/providers/gemini'
import { openai } from './models/providers/openai'
import { openrouter } from './models/providers/openrouter'
import { showsThinking, withThinkingShown } from './show-thinking'

const reply: RequestLabel = { kind: 'reply', chatId: 'chat' }
const title: RequestLabel = { kind: 'title', chatId: 'chat' }

/**
 * The body a provider sends for one call, asking for the thinking as a chat reply does. The fetch
 * keeps the body and fails, so nothing goes out.
 */
async function bodyOf(
  provider: ApiKeyProvider,
  modelId: string,
  reasoning: ReasoningLevel,
  label: RequestLabel = reply,
): Promise<Record<string, unknown>> {
  let body: Record<string, unknown> = {}
  const fetch: typeof globalThis.fetch = async (_url, init) => {
    body = JSON.parse(String(init?.body))
    throw new Error('not sent')
  }
  const model: LanguageModelV4 = withThinkingShown(provider.languageModel('key', modelId, fetch), label, (params) =>
    provider.showThinking!(params, modelId),
  )
  await generateText({ model, prompt: 'Is 391 prime?', reasoning, maxRetries: 0 }).catch(() => {})
  return body
}

describe('which calls show their thinking', () => {
  it('chat replies, continues and replays; not side jobs', () => {
    expect(['reply', 'continue', 'replay'].every((kind) => showsThinking({ ...reply, kind } as RequestLabel))).toBe(
      true,
    )
    expect(
      ['title', 'summary', 'recap', 'description'].some((kind) => showsThinking({ ...reply, kind } as RequestLabel)),
    ).toBe(false)
  })
})

describe('Anthropic', () => {
  it('knows which Claude models think when nobody asks: the Claude 5 models', () => {
    for (const id of [
      'claude-haiku-5-5',
      'claude-sonnet-5',
      'claude-opus-5-5',
      'claude-fable-5-2',
      'anthropic/claude-haiku-5.5',
      'anthropic/claude-sonnet-5',
    ])
      expect(thinksByDefault(id)).toBe(true)
    // Opus 4.7 and 4.8 hide their thought too, but don't think unless asked.
    for (const id of [
      'claude-opus-4-7',
      'claude-opus-4-8',
      'anthropic/claude-opus-4.7',
      'claude-haiku-4-5-20251001',
      'claude-sonnet-4-6',
      'claude-opus-4-20250514',
      'claude-3-5-sonnet',
    ])
      expect(thinksByDefault(id)).toBe(false)
  })

  it('asks for the summary at Default from a model that thinks anyway, and leaves an older one alone', async () => {
    expect((await bodyOf(anthropic, 'claude-haiku-5-5', 'provider-default')).thinking).toEqual({
      type: 'adaptive',
      display: 'summarized',
    })
    expect((await bodyOf(anthropic, 'claude-haiku-4-5-20251001', 'provider-default')).thinking).toBeUndefined()
    // Asking would turn Opus 4.7's thinking on, and Default means what the model does.
    expect((await bodyOf(anthropic, 'claude-opus-4-7', 'provider-default')).thinking).toBeUndefined()
  })

  it('leaves a level and Off to the AI SDK, which already asks at a level', async () => {
    const high = await bodyOf(anthropic, 'claude-haiku-5-5', 'high')
    expect(high.thinking).toEqual({ type: 'adaptive', display: 'summarized' })
    expect(high.output_config).toEqual({ effort: 'high' })
    expect((await bodyOf(anthropic, 'claude-haiku-5-5', 'none')).thinking).toEqual({ type: 'disabled' })
  })

  it('asks nothing for a title', async () => {
    expect((await bodyOf(anthropic, 'claude-haiku-5-5', 'provider-default', title)).thinking).toBeUndefined()
  })
})

describe('OpenAI', () => {
  it('asks for a detailed reasoning summary at Default and at a level, not at Off', async () => {
    expect((await bodyOf(openai, 'gpt-5-nano', 'provider-default')).reasoning).toEqual({ summary: 'detailed' })
    expect((await bodyOf(openai, 'gpt-5-nano', 'low')).reasoning).toEqual({ effort: 'low', summary: 'detailed' })
    expect((await bodyOf(openai, 'gpt-5.1', 'none')).reasoning).toEqual({ effort: 'none' })
  })
})

describe('Gemini', () => {
  it('asks for thoughts beside the level, not at Off', async () => {
    const config = (body: Record<string, unknown>) =>
      (body.generationConfig as { thinkingConfig?: unknown } | undefined)?.thinkingConfig
    expect(config(await bodyOf(gemini, 'gemini-3.5-flash', 'provider-default'))).toEqual({ includeThoughts: true })
    expect(config(await bodyOf(gemini, 'gemini-3.5-flash', 'low'))).toEqual({
      thinkingLevel: 'low',
      includeThoughts: true,
    })
    expect(config(await bodyOf(gemini, 'gemini-2.5-flash', 'none'))).toEqual({ thinkingBudget: 0 })
  })
})

describe('OpenRouter', () => {
  it('turns Claude’s reasoning on at Default, without an effort, so Claude decides and OpenRouter shows it', async () => {
    expect((await bodyOf(openrouter, 'anthropic/claude-haiku-5.5', 'provider-default')).reasoning).toEqual({
      enabled: true,
    })
    expect((await bodyOf(openrouter, 'anthropic/claude-haiku-5.5', 'high')).reasoning).toEqual({ effort: 'high' })
    expect((await bodyOf(openrouter, 'openai/gpt-6-luna', 'provider-default')).reasoning).toBeUndefined()
    expect((await bodyOf(openrouter, 'anthropic/claude-opus-4.8', 'provider-default')).reasoning).toBeUndefined()
  })
})
