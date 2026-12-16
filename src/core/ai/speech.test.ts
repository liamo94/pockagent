import { describe, expect, it, vi } from 'vitest'
import { MockSpeechModel } from './models/mock-model'
import { Reader } from './speech'

describe('Reader (12.25)', () => {
  it('turns text into audio and logs the minutes it estimates', async () => {
    const log = vi.fn()
    const reader = new Reader({
      model: async () => ({
        model: new MockSpeechModel(),
        ref: { providerId: 'openai', modelId: 'gpt-4o-mini-tts' },
        price: { input: 0, output: 0, audioMinute: 0.015 },
      }),
      log,
      now: () => 5,
    })
    const spoken = await reader.say('Hello there, this is a test.', { voice: 'coral', speed: 1, chatId: 'c' })
    expect(new TextDecoder().decode(spoken.audio.slice(0, 4))).toBe('RIFF')
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({
        at: 5,
        chatId: 'c',
        kind: 'speech',
        usage: expect.objectContaining({ audioSeconds: 2.4, estimated: true }),
      }),
    )
  })

  it('says what it needs without a model', async () => {
    const reader = new Reader({ model: async () => null, log: vi.fn() })
    await expect(reader.say('Hi', { voice: 'coral', speed: 1 })).rejects.toThrow('needs an OpenAI key')
  })
})
