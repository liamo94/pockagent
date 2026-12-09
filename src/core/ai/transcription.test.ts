import type { TranscriptionModelV4 } from '@ai-sdk/provider'
import { describe, expect, it, vi } from 'vitest'
import { MAX_TRANSCRIBE_BYTES, TRANSCRIPTION_PRICE } from '@shared/audio'
import { describeTranscription } from '@shared/requests'
import type { UsageEntry } from '@shared/types'
import { RequestRecorder } from './recorder'
import { chooseTranscription, Transcriber, type TranscriptionChoice } from './transcription'

/** A transcription model that says back how many bytes it heard. */
const model = (text?: string, duration?: number): TranscriptionModelV4 => ({
  specificationVersion: 'v4',
  provider: 'test',
  modelId: 'test-transcribe',
  doGenerate: async ({ audio }) => ({
    text: text ?? ` heard ${(audio as Uint8Array).byteLength} bytes `,
    segments: [{ text: 'heard', startSecond: 0, endSecond: 1.5 }],
    language: 'en',
    durationInSeconds: duration,
    warnings: [],
    response: { timestamp: new Date(0), modelId: 'test-transcribe' },
  }),
})

const setup = (options: { connected?: boolean; text?: string; duration?: number; recorder?: RequestRecorder } = {}) => {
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
            maxBytes: MAX_TRANSCRIBE_BYTES,
          },
    shrink,
    measure,
    ...(options.recorder ? { record: options.recorder.wrapTranscription.bind(options.recorder) } : {}),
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

  it('records the call for the inspector: the audio by its size, and the transcript', async () => {
    const recorder = new RequestRecorder(true)
    const { transcriber } = setup({ recorder })
    await transcriber.transcribe({ name: 'memo.m4a', data: new Uint8Array(10), seconds: 120, chatId: 'c' })
    const [request] = recorder.list()
    expect(request).toMatchObject({
      label: { kind: 'transcription', chatId: 'c', fileName: 'memo.m4a' },
      model: { providerId: 'openai', modelId: 'gpt-transcribe' },
      // The AI SDK works out the type from the bytes, which here say nothing: WAV is its default.
      call: { audio: '[10 bytes]', mediaType: 'audio/wav' },
      usage: { inputTokens: 0, outputTokens: 0, audioSeconds: 120, price: TRANSCRIPTION_PRICE },
      duration: expect.any(Number),
    })
    expect(describeTranscription(request!)).toEqual({
      audio: { name: 'memo.m4a', mediaType: 'audio/wav', size: '10 bytes' },
      settings: [],
      transcript: {
        text: ' heard 10 bytes ',
        language: 'en',
        seconds: 90,
        segments: [{ text: 'heard', start: 0, end: 1.5 }],
      },
    })
  })

  it('records a failed call with its error, and nothing while recording is off', async () => {
    const recorder = new RequestRecorder(true)
    const failing = new Transcriber({
      model: async () => ({
        model: { ...model(), doGenerate: async () => Promise.reject(new Error('Bad audio')) },
        ref: { providerId: 'openai', modelId: 'gpt-transcribe' },
      }),
      shrink: async (data) => data,
      record: recorder.wrapTranscription.bind(recorder),
      log: () => {},
    })
    await expect(
      failing.transcribe({ name: 'a.mp3', data: new Uint8Array(1), seconds: null, chatId: '' }),
    ).rejects.toThrow('a.mp3 couldn’t be transcribed')
    expect(recorder.list()[0]).toMatchObject({ error: 'Bad audio', duration: expect.any(Number) })

    const off = new RequestRecorder(false)
    await setup({ recorder: off }).transcriber.transcribe({
      name: 'a.mp3',
      data: new Uint8Array(1),
      seconds: 1,
      chatId: '',
    })
    expect(off.list()).toEqual([])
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

  it('sends a big file whole to a model with no limit (this Mac)', async () => {
    const shrink = vi.fn(async () => new Uint8Array(1))
    const transcriber = new Transcriber({
      model: async () => ({ model: model(), ref: { providerId: 'apple', modelId: 'speech-analyzer' } }),
      shrink,
      log: () => {},
    })
    const big = new Uint8Array(MAX_TRANSCRIBE_BYTES / 1024 + 1)
    const done = await transcriber.transcribe({ name: 'talk.wav', data: big, seconds: 60, chatId: '' })
    expect(shrink).not.toHaveBeenCalled()
    expect(done.name).toBe('talk.wav')
  })

  it('says this Mac can’t read Ogg when nothing else can transcribe it', async () => {
    const { transcriber } = setup({ connected: false })
    await expect(
      transcriber.transcribe({ name: 'voice.ogg', data: new Uint8Array(1), seconds: 1, chatId: '' }),
    ).rejects.toThrow('This Mac can’t read voice.ogg. Save it as M4A or MP3, or add an OpenAI key')
  })

  it('asks for an OpenAI key when nothing can transcribe', async () => {
    const { transcriber, logged } = setup({ connected: false })
    await expect(
      transcriber.transcribe({ name: 'memo.m4a', data: new Uint8Array(1), seconds: 1, chatId: '' }),
    ).rejects.toThrow('Add an OpenAI key')
    expect(logged).toEqual([])
  })
})

describe('chooseTranscription', () => {
  const mac = { model: model(), ref: { providerId: 'apple', modelId: 'speech-analyzer' } } as TranscriptionChoice
  const openai = { model: model(), ref: { providerId: 'openai', modelId: 'gpt-transcribe' } } as TranscriptionChoice
  const pick = (name: string, prefer: 'mac' | 'openai', withKey = true, onMac = true) =>
    chooseTranscription(name, { prefer, mac: onMac ? mac : null, provider: async () => (withKey ? openai : null) })

  it('uses this Mac unless Settings says OpenAI, and the other when the one asked for can’t', async () => {
    expect(await pick('memo.m4a', 'mac')).toBe(mac)
    expect(await pick('memo.m4a', 'openai')).toBe(openai)
    expect(await pick('memo.m4a', 'openai', false)).toBe(mac)
    expect(await pick('memo.m4a', 'mac', true, false)).toBe(openai)
  })

  it('sends what this Mac can’t read to OpenAI, or nowhere without a key', async () => {
    expect(await pick('voice.ogg', 'mac')).toBe(openai)
    expect(await pick('clip.webm', 'mac', false)).toBeNull()
  })

  it('uses only this Mac in local-only mode, and says why a file it can’t read can’t go', async () => {
    const provider = async () => openai
    expect(await chooseTranscription('memo.m4a', { prefer: 'openai', mac, provider, localOnly: true })).toBe(mac)
    await expect(chooseTranscription('voice.ogg', { prefer: 'mac', mac, provider, localOnly: true })).rejects.toThrow(
      'Local only is on, so it can’t go to OpenAI',
    )
  })
})
