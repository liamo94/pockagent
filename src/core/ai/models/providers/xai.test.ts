import { generateText, type ToolSet } from 'ai'
import { describe, expect, it } from 'vitest'
import { isXaiChatModel, xai, xaiName, xaiThinking } from './xai'

describe('SpaceXSI, formerly xAI (12.9)', () => {
  it('keeps the Grok chat models', () => {
    expect(['grok-4.7', 'grok-4.20-0309-reasoning', 'grok-4-1-fast-non-reasoning'].every(isXaiChatModel)).toBe(true)
    expect(['grok-imagine-image', 'grok-imagine-video-1.5', 'grok-voice-latest'].some(isXaiChatModel)).toBe(false)
  })

  it('names a model without its date', () => {
    expect(xaiName('grok-4.7')).toBe('Grok 4.7')
    expect(xaiName('grok-4.20-0309-non-reasoning')).toBe('Grok 4.20 Non-Reasoning')
    expect(xaiName('grok-4.20-multi-agent-0309')).toBe('Grok 4.20 Multi-Agent')
    expect(xaiName('grok-4-1-fast-reasoning')).toBe('Grok 4.1 Fast Reasoning')
  })

  it('knows which models think, and at which levels', () => {
    expect(xaiThinking('grok-4.7')).toEqual({ reasoning: true, reasoningLevels: ['low', 'medium', 'high', 'xhigh'] })
    expect(xaiThinking('grok-4.5')).toEqual({ reasoning: true, reasoningLevels: ['low', 'medium', 'high'] })
    expect(xaiThinking('grok-4.20-0309-reasoning')).toEqual({ reasoning: true, reasoningLevels: [] })
    expect(xaiThinking('grok-4.20-0309-non-reasoning')).toEqual({ reasoning: false })
    expect(xaiThinking('grok-4.3')).toBeUndefined()
  })

  it('sends the chat as its cache key, the level asked for, and its web search', async () => {
    const bodies: Record<string, unknown>[] = []
    const urls: string[] = []
    const fetch: typeof globalThis.fetch = async (url, init) => {
      urls.push(String(url))
      bodies.push(JSON.parse(String(init?.body)))
      return new Response('{"error":{"message":"stop here"}}', { status: 400 })
    }
    await generateText({
      model: xai.languageModel('xai-test', 'grok-4.7', fetch),
      prompt: 'Hi',
      maxRetries: 0,
      reasoning: 'high',
      tools: xai.webSearch!.tools('grok-4.7') as ToolSet,
      providerOptions: xai.sameHost!('chat-1'),
    }).catch(() => null)
    expect(bodies[0]).toMatchObject({
      model: 'grok-4.7',
      prompt_cache_key: 'chat-1',
      reasoning: { effort: 'high' },
      tools: [{ type: 'web_search' }],
    })
    // The docs' address since the rename; api.x.ai still answers too.
    expect(urls[0]).toBe('https://api.grok.com/v1/responses')
  })

  it('is SpaceXSI, still found as xAI', () => {
    expect(xai.name).toBe('SpaceXSI')
    expect(xai.formerly).toBe('xAI')
    expect(xai.warmUrl).toBe('https://api.grok.com/v1/models')
  })
})
