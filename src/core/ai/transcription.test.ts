import type { TranscriptionModelV4 } from '@ai-sdk/provider'
import { describe, expect, it, vi } from 'vitest'
import { MAX_TRANSCRIBE_BYTES, TRANSCRIPTION_PRICE } from '@shared/audio'
import type { UsageEntry } from '@shared/types'
import { Transcriber } from './transcription'

/** A transcription model that says back how many bytes it heard. */
const model = (text?: string, duration?: number): TranscriptionModelV4 => ({
  specificationVersion: 'v4',
  provider: 'test',
  modelId: 'test-transcribe',
  doGenerate: async ({ audio }) => ({
    text: text ?? ` heard ${(audio as Uint8Array).byteLength} bytes `,
    segments: [],
    language: 'en',
    durationInSeconds: duration,
    warnings: [],
    response: { timestamp: new Date(0), modelId: 'test-transcribe' },
  }),
})

const setup = (options: { connected?: boolean; text?: string; duration?: number } = {}) => {
  const logged: UsageEntry[] = []
  const shrink = vi.fn(async () => new Uint8Array(1000))
  const measure = vi.fn(async (): Promise<number | null> => 42)
  const transcriber = new Transcriber({
    model: async () =>
      options.connected === false
        ? null
        : {
            model: model(options.text, 'duration' in options ? options.duration : 90),
            ref: { providerId: 'openai', modelId: 'gpt-transcribe' },
            price: TRANSCRIPTION_PRICE,
          },
    shrink,
    measure,
    log: (entry) => logged.push(entry),
    now: () => 5,
  })
  return { transcriber, logged, shrink, measure }
}

describe('Transcriber', () => {
  it('transcribes audio, counts its words, and logs its price by the minute', async () => {
    const { transcriber, logged, shrink } = setup()
    const done = await transcriber.transcribe({ name: 'memo.m4a', data: new Uint8Array(10), seconds: 120, chatId: 'c' })
    expect(done).toMatchObject({ text: 'heard 10 bytes', info: { seconds: 120, words: 3 }, name: 'memo.m4a' })
    expect(shrink).not.toHaveBeenCalled()
    expect(logged).toEqual([
      {
        at: 5,
        chatId: 'c',
        kind: 'transcription',
        model: { providerId: 'openai', modelId: 'gpt-transcribe' },
        usage: { inputTokens: 0, outputTokens: 0, audioSeconds: 120, price: TRANSCRIPTION_PRICE },
      },
    ])
  })

  it('takes the length from the model when the UI couldn’t read it', async () => {
    const { transcriber } = setup()
    const done = await transcriber.transcribe({ name: 'a.ogg', data: new Uint8Array(1), seconds: null, chatId: '' })
    expect(done.info.seconds).toBe(90)
  })

  it('measures the audio it sent when neither the UI nor the model says how long it is', async () => {
    const { transcriber, logged, measure } = setup({ duration: undefined })
    const big = new Uint8Array(MAX_TRANSCRIBE_BYTES + 1)
    const done = await transcriber.transcribe({ name: 'talk.wav', data: big, seconds: null, chatId: '' })
    expect(measure).toHaveBeenCalledWith(new Uint8Array(1000), 'talk.m4a')
    expect(done.info.seconds).toBe(42)
    expect(logged[0]?.usage.audioSeconds).toBe(42)
    measure.mockResolvedValueOnce(null)
    const unknown = await transcriber.transcribe({ name: 'a.ogg', data: new Uint8Array(1), seconds: null, chatId: '' })
    expect(unknown.info.seconds).toBeNull()
  })

  it('shrinks a file over 25 MB first, and keeps the smaller copy', async () => {
    const { transcriber, shrink } = setup()
    const big = new Uint8Array(MAX_TRANSCRIBE_BYTES + 1)
    const done = await transcriber.transcribe({ name: 'talk.wav', data: big, seconds: 3600, chatId: 'c' })
    expect(shrink).toHaveBeenCalledWith(big, 'talk.wav')
    expect(done).toMatchObject({ name: 'talk.m4a', mediaType: 'audio/mp4', text: 'heard 1000 bytes' })
  })

  it('refuses what it can’t shrink or send', async () => {
    const big = new Uint8Array(MAX_TRANSCRIBE_BYTES + 1)
    const { transcriber, shrink } = setup()
    await expect(transcriber.transcribe({ name: 'v.ogg', data: big, seconds: null, chatId: '' })).rejects.toThrow(
      'Save it as M4A or MP3',
    )
    shrink.mockResolvedValueOnce(big)
    await expect(transcriber.transcribe({ name: 'v.wav', data: big, seconds: null, chatId: '' })).rejects.toThrow(
      'too long to transcribe',
    )
    await expect(
      transcriber.transcribe({ name: 'v.txt', data: new Uint8Array(1), seconds: null, chatId: '' }),
    ).rejects.toThrow('isn’t an audio file')
  })

  it('asks for an OpenAI key when nothing can transcribe', async () => {
    const { transcriber, logged } = setup({ connected: false })
    await expect(
      transcriber.transcribe({ name: 'memo.m4a', data: new Uint8Array(1), seconds: 1, chatId: '' }),
    ).rejects.toThrow('Add an OpenAI key')
    expect(logged).toEqual([])
  })
})
