import { describe, expect, it, vi } from 'vitest'
import type { TranscriptionModelV4 } from '@ai-sdk/provider'
import { listen, macRecogniser, openAIRecogniser, type StreamHelper } from './dictation'

describe('words as you speak (12.25)', () => {
  it('on this Mac, settles finals and shows the newest partial after them', async () => {
    const sent: number[] = []
    const stream: StreamHelper = async function* (command, request, audio) {
      expect(command).toBe('listen')
      expect(request).toEqual({ language: 'en_GB', download: true })
      for await (const chunk of audio as unknown as AsyncIterable<Uint8Array>) sent.push(chunk.byteLength)
      yield { type: 'listening', language: 'en_GB' }
      yield { type: 'partial', text: 'I scream' }
      yield { type: 'partial', text: 'Ice cream for' }
      yield { type: 'final', text: 'Ice cream for everyone.' }
      yield { type: 'partial', text: 'Thanks' }
      yield { type: 'done' }
    }
    const heard = vi.fn()
    const listening = listen(macRecogniser(stream, { language: 'en_GB', download: true }), heard)
    expect(listening.rate).toBe(16_000)
    listening.hear(new Uint8Array(320))
    listening.hear(new Uint8Array(160))
    expect(await listening.stop()).toBe('Ice cream for everyone. Thanks')
    expect(sent).toEqual([320, 160])
    expect(heard.mock.calls.map(([h]) => h)).toEqual([
      { said: '', tentative: 'I scream' },
      { said: '', tentative: 'Ice cream for' },
      { said: 'Ice cream for everyone.', tentative: '' },
      { said: 'Ice cream for everyone.', tentative: 'Thanks' },
    ])
  })

  it('with OpenAI, adds its deltas as they come and logs the minutes it heard', async () => {
    const model: TranscriptionModelV4 = {
      specificationVersion: 'v4',
      provider: 'openai',
      modelId: 'gpt-live-transcribe',
      doGenerate: () => Promise.reject(new Error('not this')),
      doStream: async ({ audio }) => ({
        stream: new ReadableStream({
          async start(controller) {
            for await (const _ of audio as unknown as AsyncIterable<Uint8Array>) void _
            controller.enqueue({ type: 'stream-start', warnings: [] })
            controller.enqueue({ type: 'transcript-delta', delta: 'Hello ' })
            controller.enqueue({ type: 'transcript-delta', delta: 'there.' })
            controller.enqueue({ type: 'finish', text: 'Hello there.', segments: [] })
            controller.close()
          },
        }),
        response: { timestamp: new Date(0), modelId: 'gpt-live-transcribe' },
      }),
    }
    const log = vi.fn()
    const heard = vi.fn()
    const listening = listen(
      openAIRecogniser({ model, ref: { providerId: 'openai', modelId: 'gpt-live-transcribe' } }, log, { now: () => 1 }),
      heard,
    )
    expect(listening.rate).toBe(24_000)
    listening.hear(new Uint8Array(48_000)) // one second
    expect(await listening.stop()).toBe('Hello there.')
    expect(heard).toHaveBeenLastCalledWith({ said: 'Hello there.', tentative: '' })
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'transcription', usage: expect.objectContaining({ audioSeconds: 1 }) }),
    )
  })
})
