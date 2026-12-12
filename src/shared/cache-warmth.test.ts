import { describe, expect, it } from 'vitest'
import { cacheLasts, cacheWarmth, cachesLikeAnthropic, nextMessageCost, warmthLabel } from './cache-warmth'
import type { Chat, Message } from './types'

const MINUTE = 60_000
const now = 1_000 * MINUTE
const haiku = { providerId: 'anthropic', modelId: 'claude-haiku-5-5' } as const
const chat = (model: Chat['model'] = haiku) => ({ model }) as Chat
const reply = (minutesAgo: number, model: Chat['model'] = haiku) =>
  ({ role: 'assistant', model, createdAt: now - minutesAgo * MINUTE }) as Message

describe('cachesLikeAnthropic', () => {
  it('goes by the provider, whichever key (8.16a)', () => {
    expect(cachesLikeAnthropic({ providerId: 'anthropic~work', modelId: 'claude-sonnet-5' })).toBe(true)
    expect(cachesLikeAnthropic({ providerId: 'openrouter~team', modelId: 'anthropic/claude-sonnet-5' })).toBe(true)
    expect(cacheLasts({ providerId: 'openai~work', modelId: 'gpt-6' }, '1h')).toBe(10 * 60_000)
  })
})

describe('cacheWarmth', () => {
  it('is warm until the cache’s time runs out after the last reply', () => {
    expect(cacheWarmth(chat(), [reply(30)], '1h', now)).toEqual({ warm: true, until: now + 30 * MINUTE })
    expect(cacheWarmth(chat(), [reply(30)], '5m', now)).toEqual({ warm: false, since: now - 25 * MINUTE })
  })

  it('goes by the last reply on the chat’s model, since each model has its own cache', () => {
    const other = { providerId: 'anthropic', modelId: 'claude-sonnet-5-5' } as const
    expect(cacheWarmth(chat(), [reply(30), reply(1, other)], '5m', now)).toMatchObject({ warm: false })
    expect(cacheWarmth(chat(other), [reply(30)], '1h', now)).toEqual({ warm: false, since: null })
  })

  it('is cold after compacting, since the summary changes the start of the request', () => {
    const summary = { role: 'summary', createdAt: now } as Message
    expect(cacheWarmth(chat(), [reply(1), summary], '1h', now)).toEqual({ warm: false, since: now })
    expect(cacheWarmth(chat(), [summary, reply(1)], '1h', now)).toMatchObject({ warm: true })
  })

  it('follows only Claude and OpenAI, whose caches we know', () => {
    expect(cacheLasts({ providerId: 'openai', modelId: 'gpt-6' }, '1h')).toBe(10 * MINUTE)
    expect(cacheWarmth(chat({ providerId: 'claude-code', modelId: 'haiku' }), [], '1h', now)).toBeNull()
  })

  it('follows Claude through OpenRouter as on an Anthropic key, and none of its other models (7.9)', () => {
    const claude = { providerId: 'openrouter', modelId: 'anthropic/claude-haiku-5.5' }
    expect(cacheLasts(claude, '1h')).toBe(60 * MINUTE)
    expect(cacheLasts(claude, '5m')).toBe(5 * MINUTE)
    expect(cacheLasts({ providerId: 'openrouter', modelId: 'openai/gpt-6' }, '1h')).toBeNull()
  })
})

describe('nextMessageCost', () => {
  const price = { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 }

  it('writes a cold Anthropic chat at the write price for how long it’s kept, and reads it warm', () => {
    expect(nextMessageCost(haiku, 1_000_000, price, '1h')).toEqual({ cold: 4, warm: 0.2 })
    expect(nextMessageCost(haiku, 1_000_000, price, '5m')).toEqual({ cold: 2.5, warm: 0.2 })
    const routed = { providerId: 'openrouter', modelId: 'anthropic/claude-haiku-5.5' }
    expect(nextMessageCost(routed, 1_000_000, { ...price, cacheWriteHour: 3.5 }, '1h')).toEqual({
      cold: 3.5,
      warm: 0.2,
    })
  })

  it('prices a long chat at its tier (7.23)', () => {
    const tiered = { ...price, tiers: [{ above: 100_000, input: 10, output: 50, cacheRead: 1, cacheWrite: 12.5 }] }
    expect(nextMessageCost(haiku, 1_000_000, tiered, '5m')).toEqual({ cold: 12.5, warm: 1 })
    expect(nextMessageCost(haiku, 100_000, tiered, '5m')).toEqual({ cold: 0.25, warm: 0.02 })
  })

  it('reads a cold OpenAI chat at the full input price', () => {
    const gpt = { providerId: 'openai', modelId: 'gpt-6' }
    expect(nextMessageCost(gpt, 1_000_000, price, '1h')).toEqual({ cold: 2, warm: 0.2 })
    expect(nextMessageCost(gpt, 1_000_000, undefined, '1h')).toBeNull()
  })
})

it('says how long the cache has left', () => {
  expect(warmthLabel({ warm: true, until: now + 42 * MINUTE }, now)).toBe('Warm for 42 more minutes')
  expect(warmthLabel({ warm: true, until: now + 20_000 }, now)).toBe('Warm for 1 more minute')
  expect(warmthLabel({ warm: false, since: now }, now)).toBe('Cold')
})
