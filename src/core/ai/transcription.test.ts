import type { TranscriptionModelV4 } from '@ai-sdk/provider'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MAX_TRANSCRIBE_BYTES, TRANSCRIPTION_PRICE } from '@shared/audio'
import { describeTranscription } from '@shared/requests'
import type { UsageEntry } from '@shared/types'
import { RequestRecorder } from './recorder'
import { chooseTranscription, Transcriber, watchUpload, type TranscriptionChoice } from './transcription'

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
  const shrink = vi.fn<(data: Uint8Array, name: string) => Promise<Uint8Array>>(async () => new Uint8Array(1000))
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
    // By reference: toHaveBeenCalledWith compares 25 MB byte by byte, over 5 s on a CI Mac.
    expect(shrink.mock.calls[0]?.[0]).toBe(big)
    expect(shrink.mock.calls[0]?.[1]).toBe('talk.wav')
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

describe('stopping a transcription (7.22)', () => {
  afterEach(() => vi.unstubAllGlobals())

  /**
   * A provider that sends the audio with the fetch it's given, to a server that reads it all
   * (`upload: 'whole'`) or stops partway, and then takes its time.
   */
  const slowProvider = (upload: 'whole' | 'partway') => {
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      const reader = (init.body as ReadableStream<Uint8Array>).getReader()
      if (upload === 'whole') while (!(await reader.read()).done);
      else await reader.read()
      return new Promise<Response>((_, failed) =>
        init.signal!.addEventListener('abort', () => failed(new DOMException('aborted', 'AbortError'))),
      )
    })
    const logged: UsageEntry[] = []
    const transcriber = new Transcriber({
      model: async (_name, watch) => ({
        model: {
          specificationVersion: 'v4',
          provider: 'test',
          modelId: 'test-transcribe',
          doGenerate: async ({ audio, abortSignal }) => {
            const body = new FormData()
            body.append('file', new Blob([audio as Uint8Array<ArrayBuffer>]))
            await watch.fetch!('https://api.example/transcribe', { method: 'POST', body, signal: abortSignal })
            throw new Error('unreachable')
          },
        },
        ref: { providerId: 'openai', modelId: 'gpt-transcribe' },
        price: TRANSCRIPTION_PRICE,
      }),
      shrink: async (data) => data,
      log: (entry) => logged.push(entry),
      now: () => 5,
    })
    return { transcriber, logged }
  }

  const stopSoon = (): AbortSignal => {
    const stop = new AbortController()
    setTimeout(() => stop.abort(), 20)
    return stop.signal
  }

  it('logs nothing when stopped before the audio had all gone', async () => {
    const { transcriber, logged } = slowProvider('partway')
    const data = new Uint8Array(200_000)
    await expect(
      transcriber.transcribe({ name: 'memo.m4a', data, seconds: 60, chatId: 'c', signal: stopSoon() }),
    ).rejects.toThrow('Stopped transcribing memo.m4a.')
    expect(logged).toEqual([])
  })

  it('logs an estimate when stopped after it had, since the provider may still charge', async () => {
    const { transcriber, logged } = slowProvider('whole')
    await expect(
      transcriber.transcribe({
        name: 'memo.m4a',
        data: new Uint8Array(10),
        seconds: 60,
        chatId: 'c',
        signal: stopSoon(),
      }),
    ).rejects.toThrow('Stopped')
    expect(logged).toEqual([
      {
        at: 5,
        chatId: 'c',
        kind: 'transcription',
        model: { providerId: 'openai', modelId: 'gpt-transcribe' },
        usage: { inputTokens: 0, outputTokens: 0, audioSeconds: 60, price: TRANSCRIPTION_PRICE, estimated: true },
      },
    ])
  })

  it('sends nothing when stopped before the call', async () => {
    const model = vi.fn()
    const transcriber = new Transcriber({ model, shrink: async (d) => d, log: () => {} })
    const stop = new AbortController()
    stop.abort()
    model.mockResolvedValue({ model: { doGenerate: vi.fn() }, ref: { providerId: 'openai', modelId: 'x' } })
    await expect(
      transcriber.transcribe({
        name: 'memo.m4a',
        data: new Uint8Array(1),
        seconds: 1,
        chatId: '',
        signal: stop.signal,
      }),
    ).rejects.toThrow()
  })

  it('watchUpload says so only once the body has all been read', async () => {
    let sent = false
    let readAll = false
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      const reader = (init.body as ReadableStream<Uint8Array>).getReader()
      await reader.read()
      expect(sent).toBe(false)
      while (!(await reader.read()).done);
      readAll = true
      return new Response('ok')
    })
    const fetch = watchUpload(() => (sent = true))
    const res = await fetch('https://api.example/x', { method: 'POST', body: new Uint8Array(500_000) })
    expect(await res.text()).toBe('ok')
    expect(readAll && sent).toBe(true)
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

describe('Transcriber.labelSpeakers (8.14)', () => {
  /** Google's model: answers with two voices, and says how many bytes it heard each time. */
  const google = (): TranscriptionModelV4 & { heard: number[] } => {
    const heard: number[] = []
    return {
      heard,
      specificationVersion: 'v4',
      provider: 'google',
      modelId: 'gemini-transcribe-1',
      doGenerate: async ({ audio, providerOptions }) => {
        heard.push((audio as Uint8Array).byteLength)
        expect(providerOptions).toEqual({ google: { diarization: true } })
        const annotations = [
          { type: 'word_info', speaker: 'spk:0', text: 'Hello.' },
          { type: 'word_info', speaker: 'spk:1', text: 'Hi.' },
        ]
        return {
          text: 'Hello. Hi.',
          segments: [],
          language: undefined,
          durationInSeconds: undefined,
          warnings: [],
          response: {
            timestamp: new Date(0),
            modelId: 'gemini-transcribe-1',
            body: { steps: [{ content: [{ type: 'text', text: 'Hello. Hi.', annotations }] }] },
          },
        }
      },
    }
  }
  const make = (speakers: (TranscriptionModelV4 & { heard: number[] }) | null) => {
    const logged: UsageEntry[] = []
    const split = vi.fn(async (_: Uint8Array, __: string, seconds: number) =>
      [new Uint8Array(3), new Uint8Array(4)].slice(0, seconds ? 2 : 1),
    )
    const transcriber = new Transcriber({
      model: async () => null,
      speakers: async () =>
        speakers && {
          model: speakers,
          ref: { providerId: 'gemini', modelId: 'gemini-transcribe-1' },
          price: { input: 0, output: 0, audioMinute: 0.0032 },
        },
      split,
      shrink: async () => new Uint8Array(1),
      log: (entry) => logged.push(entry),
      now: () => 5,
    })
    return { transcriber, logged, split }
  }

  it('labels who said what and logs it, keeping the audio as it was', async () => {
    const google1 = google()
    const { transcriber, logged, split } = make(google1)
    const audio = new Uint8Array(10)
    const done = await transcriber.labelSpeakers({ name: 'call.m4a', data: audio, seconds: 60, chatId: 'c' })
    expect(done).toMatchObject({
      text: 'Speaker 1: Hello.\nSpeaker 2: Hi.',
      info: { seconds: 60, words: 2, speakers: 2 },
      data: audio,
    })
    expect(split).not.toHaveBeenCalled()
    expect(logged[0]!.usage).toMatchObject({ audioSeconds: 60 })
  })

  it('sends a recording over 15 minutes in parts', async () => {
    const google1 = google()
    const { transcriber, split, logged } = make(google1)
    const done = await transcriber.labelSpeakers({
      name: 'call.m4a',
      data: new Uint8Array(10),
      seconds: 1200,
      chatId: 'c',
    })
    expect(split).toHaveBeenCalledWith(expect.any(Uint8Array), 'call.m4a', 900)
    expect(google1.heard).toEqual([3, 4])
    expect(done.text).toContain('[Part 2 of 2, from 15:00; speaker numbers start again]')
    // Each part is logged as it's done, so one paid for before a later part fails still counts.
    expect(logged.map((l) => l.usage.audioSeconds)).toEqual([900, 300])
  })

  it('says to add a Gemini key when there’s none', async () => {
    await expect(
      make(null).transcriber.labelSpeakers({ name: 'call.m4a', data: new Uint8Array(1), seconds: 5, chatId: '' }),
    ).rejects.toThrow('Add a Gemini key in Settings to tell who said what.')
  })
})
