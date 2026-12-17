import { describe, expect, it, vi } from 'vitest'
import type { TranscriptionModelV4 } from '@ai-sdk/provider'
import {
  elevenLabsRecogniser,
  latinStops,
  listen,
  macRecogniser,
  openAIRecogniser,
  type Socket,
  type StreamHelper,
} from './dictation'
import { SCRIBE_LIVE_PRICE } from './transcription-services'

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

  describe('with ElevenLabs', () => {
    /** A WebSocket the test plays ElevenLabs on: what pockagent sent, and a way to answer. */
    function fakeSocket() {
      const listeners: Record<string, ((event: { data: unknown }) => void)[]> = {}
      const socket = {
        url: '',
        sent: [] as { message_type: string; audio_base_64: string; commit: boolean; sample_rate: number }[],
        closed: false,
        send: (data: string) => void socket.sent.push(JSON.parse(data)),
        close: () => void (socket.closed = true),
        addEventListener: (type: string, listener: (event: { data: unknown }) => void) =>
          void (listeners[type] ??= []).push(listener),
        say: (message: object) => listeners.message?.forEach((l) => l({ data: JSON.stringify(message) })),
        fire: (type: 'close' | 'error') => listeners[type]?.forEach((l) => l({ data: null })),
        connect: (url: string) => {
          socket.url = url
          return socket as unknown as Socket
        },
        connected: () => vi.waitFor(() => expect(socket.url).not.toBe('')),
      }
      return socket
    }
    const tokenFetch = (status = 200) =>
      vi.fn(async () => new Response(JSON.stringify({ token: 'sutkn_1' }), { status }))

    it('buys a token, settles runs as you pause, and settles the rest when you stop', async () => {
      const socket = fakeSocket()
      const fetch = tokenFetch()
      const log = vi.fn()
      const heard = vi.fn()
      const listening = listen(
        elevenLabsRecogniser('xi-key', log, {
          language: 'en_GB',
          chatId: 'c1',
          now: () => 1,
          fetch,
          connect: socket.connect,
        }),
        heard,
      )
      expect(listening.rate).toBe(16_000)
      listening.hear(new Uint8Array(32_000)) // one second
      await socket.connected()
      expect(fetch).toHaveBeenCalledWith(
        'https://api.elevenlabs.io/v1/single-use-token/realtime_scribe',
        expect.objectContaining({ method: 'POST', headers: { 'xi-api-key': 'xi-key' } }),
      )
      const url = new URL(socket.url)
      expect(url.origin + url.pathname).toBe('wss://api.elevenlabs.io/v1/speech-to-text/realtime')
      expect(Object.fromEntries(url.searchParams)).toEqual({
        model_id: 'scribe_v2_realtime',
        audio_format: 'pcm_16000',
        commit_strategy: 'vad',
        language_code: 'en',
        token: 'sutkn_1',
      })
      // Nothing goes until the session starts.
      expect(socket.sent).toEqual([])
      socket.say({ message_type: 'session_started', session_id: 's', config: {} })
      await vi.waitFor(() => expect(socket.sent).toHaveLength(1))
      expect(socket.sent[0]).toMatchObject({ message_type: 'input_audio_chunk', commit: false, sample_rate: 16_000 })
      expect(Buffer.from(socket.sent[0]!.audio_base_64, 'base64').byteLength).toBe(32_000)
      socket.say({ message_type: 'partial_transcript', text: 'I scream' })
      socket.say({ message_type: 'partial_transcript', text: 'Ice cream for everyone' })
      socket.say({ message_type: 'committed_transcript', text: 'Ice cream for everyone.' })
      socket.say({ message_type: 'partial_transcript', text: 'Thanks' })
      const stopped = listening.stop()
      // The last run is still a guess, so it asks for it settled.
      await vi.waitFor(() => expect(socket.sent.at(-1)).toMatchObject({ audio_base_64: '', commit: true }))
      socket.say({ message_type: 'committed_transcript', text: 'Thanks.' })
      expect(await stopped).toBe('Ice cream for everyone. Thanks.')
      expect(socket.closed).toBe(true)
      expect(heard.mock.calls.map(([h]) => h)).toEqual([
        { said: '', tentative: 'I scream' },
        { said: '', tentative: 'Ice cream for everyone' },
        { said: 'Ice cream for everyone.', tentative: '' },
        { said: 'Ice cream for everyone.', tentative: 'Thanks' },
        { said: 'Ice cream for everyone. Thanks.', tentative: '' },
      ])
      expect(log).toHaveBeenCalledWith({
        at: 1,
        chatId: 'c1',
        kind: 'transcription',
        model: { providerId: 'elevenlabs', modelId: 'scribe_v2_realtime' },
        usage: { inputTokens: 0, outputTokens: 0, audioSeconds: 1, price: SCRIBE_LIVE_PRICE },
      })
    })

    it('punctuates English as English, not with the 。 Scribe sometimes picks (tried live)', () => {
      expect(latinStops('Ice cream for everyone。 Thanks。')).toBe('Ice cream for everyone. Thanks.')
      expect(latinStops('Can you help？ Yes，now！')).toBe('Can you help? Yes, now!')
      expect(latinStops('我想订一张桌子。')).toBe('我想订一张桌子。')
      expect(latinStops('ありがとう。Thanks.')).toBe('ありがとう。Thanks.')
    })

    /** A recogniser on a fake ElevenLabs, its session started. */
    async function started(heard = vi.fn()) {
      const socket = fakeSocket()
      const listening = listen(
        elevenLabsRecogniser('xi-key', vi.fn(), { fetch: tokenFetch(), connect: socket.connect }),
        heard,
      )
      await socket.connected()
      socket.say({ message_type: 'session_started', session_id: 's', config: {} })
      return { socket, listening }
    }

    it('asks for the rest when you stop, and a run a pause settled waits for the words after it (Review)', async () => {
      const { socket, listening } = await started()
      socket.say({ message_type: 'committed_transcript', text: 'Book it.' })
      // Nothing tentative, but it may not have heard the last words yet: it still asks.
      const stopped = listening.stop()
      await vi.waitFor(() => expect(socket.sent.at(-1)).toMatchObject({ commit: true }))
      // A pause's settle crosses with the stop, then the words after it come in and settle.
      socket.say({ message_type: 'committed_transcript', text: 'Thanks' })
      socket.say({ message_type: 'partial_transcript', text: 'very much' })
      await new Promise((r) => setTimeout(r, 450))
      socket.say({ message_type: 'committed_transcript', text: 'very much.' })
      expect(await stopped).toBe('Book it. Thanks very much.')
    })

    it('ends at once on silence after you stop', async () => {
      const { socket, listening } = await started()
      socket.say({ message_type: 'committed_transcript', text: 'Done.' })
      const stopped = listening.stop()
      await vi.waitFor(() => expect(socket.sent.at(-1)).toMatchObject({ commit: true }))
      socket.say({ message_type: 'insufficient_audio_activity', error: 'No speech.' })
      expect(await stopped).toBe('Done.')
    })

    it('keeps what’s shown when it fails or closes after you stop (Review)', async () => {
      const late = await started()
      late.socket.say({ message_type: 'partial_transcript', text: 'Two minutes of words' })
      const stopped = late.listening.stop()
      await vi.waitFor(() => expect(late.socket.sent.at(-1)).toMatchObject({ commit: true }))
      late.socket.say({ message_type: 'commit_throttled', error: 'Too many commits.' })
      expect(await stopped).toBe('Two minutes of words')

      const closed = await started()
      closed.socket.say({ message_type: 'committed_transcript', text: 'Kept.' })
      const ended = closed.listening.stop()
      await vi.waitFor(() => expect(closed.socket.sent.at(-1)).toMatchObject({ commit: true }))
      closed.socket.fire('close')
      expect(await ended).toBe('Kept.')

      // Before you stop, a closed connection is an error.
      const early = await started()
      early.socket.fire('close')
      await expect(early.listening.stop()).rejects.toThrow('ElevenLabs closed the connection before you stopped.')
    })

    it('stops waiting when ElevenLabs never answers, counting from the stop (Review)', async () => {
      vi.useFakeTimers()
      try {
        const listening = listen(
          elevenLabsRecogniser('xi-key', vi.fn(), { fetch: () => new Promise<Response>(() => {}) }),
          vi.fn(),
        )
        listening.hear(new Uint8Array(3_200))
        const stopped = listening.stop()
        const failed = expect(stopped).rejects.toThrow('ElevenLabs didn’t answer in time. Try again.')
        await vi.advanceTimersByTimeAsync(3_000)
        await failed
      } finally {
        vi.useRealTimers()
      }
    })

    it('never connects once it’s cancelled, and sends nothing after a failure (Review)', async () => {
      let pay!: (r: Response) => void
      const connect = vi.fn()
      const listening = listen(
        elevenLabsRecogniser('xi-key', vi.fn(), { fetch: () => new Promise<Response>((r) => (pay = r)), connect }),
        vi.fn(),
      )
      listening.cancel()
      pay(new Response(JSON.stringify({ token: 'sutkn_1' })))
      await new Promise((r) => setTimeout(r, 10))
      expect(connect).not.toHaveBeenCalled()

      const { socket, listening: broke } = await started()
      socket.say({ message_type: 'quota_exceeded', error: 'Quota exceeded.' })
      const before = socket.sent.length
      broke.hear(new Uint8Array(3_200))
      await new Promise((r) => setTimeout(r, 10))
      expect(socket.sent).toHaveLength(before)
      await expect(broke.stop()).rejects.toThrow('Your ElevenLabs account is out of credits.')
      expect(socket.closed).toBe(true)
    })

    it('says what to do when the key is refused, with ElevenLabs’ own reason otherwise', async () => {
      const refused = listen(elevenLabsRecogniser('bad', vi.fn(), { fetch: tokenFetch(401) }), vi.fn())
      await expect(refused.stop()).rejects.toThrow('ElevenLabs didn’t accept the key. Check it in Settings → Audio.')
      const fetch = vi.fn(
        async () => new Response(JSON.stringify({ detail: { message: 'Quota exceeded.' } }), { status: 402 }),
      )
      const broke = listen(elevenLabsRecogniser('xi-key', vi.fn(), { fetch }), vi.fn())
      await expect(broke.stop()).rejects.toThrow('ElevenLabs couldn’t transcribe it (402): Quota exceeded.')
    })
  })
})
