import type { TranscriptionModelV4 } from '@ai-sdk/provider'
import { experimental_streamTranscribe as streamTranscribe } from 'ai'
import type { ModelPrice, ModelRef } from '@shared/types'
import type { LogUsage } from './usage-meter'

/**
 * Words as you speak (12.25): streaming speech recognition. The microphone's sound goes to the
 * recogniser a tenth of a second at a time, and it says back its best guess at the words so far.
 * The newest words are rough, and change as more sound arrives ("I scream" becomes "ice cream"
 * once the sentence goes on); older ones settle and stop changing. So what it heard comes in two
 * parts: what's `said` (settled) and the `tentative` rest, shown lighter in the composer. This Mac
 * does it with Apple's SpeechAnalyzer (through the helper), OpenAI with gpt-live-transcribe and
 * ElevenLabs with its realtime Scribe, each over a WebSocket. The others transcribe the recording
 * when you stop (core/ai/transcription.ts). See
 * docs/concepts/transcription.md.
 */

export interface Heard {
  /** Words that won't change any more. */
  said: string
  /** The newest words, still the recogniser's guess. */
  tentative: string
}

/** A recogniser that listens as you speak: the sound it takes, and how to run it. */
export interface LiveRecogniser {
  /** The sample rate of the 16-bit mono PCM it takes. */
  rate: number
  /** Runs until `audio` ends, saying what it heard as it goes; resolves to all of it. */
  run(audio: ReadableStream<Uint8Array>, onHeard: (heard: Heard) => void, signal: AbortSignal): Promise<string>
}

/** One time you speak: sound in as it comes, words out as they're heard. */
export interface Listening {
  readonly rate: number
  hear(pcm: Uint8Array): void
  /** No more sound: resolves to everything said once the last words settle. */
  stop(): Promise<string>
  /** Throws it all away. */
  cancel(): void
}

export function listen(recogniser: LiveRecogniser, onHeard: (heard: Heard) => void): Listening {
  const controller = new AbortController()
  let feed: ReadableStreamDefaultController<Uint8Array> | undefined
  const audio = new ReadableStream<Uint8Array>({ start: (c) => void (feed = c) })
  const done = recogniser.run(audio, onHeard, controller.signal)
  // Cancelled, it's no one's to read.
  done.catch(() => {})
  return {
    rate: recogniser.rate,
    hear: (pcm) => feed?.enqueue(pcm),
    stop: () => {
      feed?.close()
      return done
    },
    cancel: () => {
      controller.abort()
      try {
        feed?.close()
      } catch {
        // Already closed.
      }
    },
  }
}

/** How many seconds `bytes` of 16-bit mono PCM at `rate` is. */
const secondsOf = (bytes: number, rate: number): number => bytes / 2 / rate

/** Counts the sound as it passes, for what the time was worth. */
function counted(audio: ReadableStream<Uint8Array>, count: (bytes: number) => void): ReadableStream<Uint8Array> {
  return audio.pipeThrough(
    new TransformStream({
      transform(chunk, controller) {
        count(chunk.byteLength)
        controller.enqueue(chunk)
      },
    }),
  )
}

/**
 * OpenAI's live transcription (gpt-live-transcribe), through the AI SDK's streamed transcription:
 * 24 kHz PCM over its Realtime API's WebSocket. Its words come as deltas, each settled. Logged by
 * the minute of sound sent.
 */
export function openAIRecogniser(
  choice: { model: TranscriptionModelV4; ref: ModelRef; price?: ModelPrice },
  log: LogUsage,
  options: { chatId?: string; now?: () => number } = {},
): LiveRecogniser {
  const rate = 24_000
  return {
    rate,
    async run(audio, onHeard, signal) {
      let bytes = 0
      const result = streamTranscribe({
        model: choice.model,
        audio: counted(audio, (n) => (bytes += n)),
        inputAudioFormat: { type: 'audio/pcm', rate },
        abortSignal: signal,
      })
      let said = ''
      try {
        for await (const part of result.fullStream) {
          if (part.type === 'transcript-delta') said += part.delta
          else if (part.type === 'transcript-final') said = part.text
          else if (part.type === 'error') throw part.error instanceof Error ? part.error : new Error(String(part.error))
          else continue
          onHeard({ said, tentative: '' })
        }
      } finally {
        if (bytes > 0)
          log({
            at: (options.now ?? Date.now)(),
            chatId: options.chatId ?? '',
            kind: 'transcription',
            model: choice.ref,
            usage: {
              inputTokens: 0,
              outputTokens: 0,
              audioSeconds: secondsOf(bytes, rate),
              ...(choice.price && { price: choice.price }),
            },
          })
      }
      return said.trim()
    },
  }
}

/** The WebSocket the ElevenLabs recogniser talks over: the standard one, which Node has too. */
export interface Socket {
  send(data: string): void
  close(code?: number): void
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void
  addEventListener(type: 'close' | 'error', listener: () => void): void
}

/** ElevenLabs' realtime Scribe, and its price by the minute ($0.22 an hour, against batch's $0.20). */
export const SCRIBE_LIVE_MODEL = 'scribe_v2_realtime'
export const SCRIBE_LIVE_PRICE: ModelPrice = { input: 0, output: 0, audioMinute: 0.22 / 60 }

/** What ElevenLabs sends when it gives up: each has an `error`, and ends the transcription. */
const SCRIBE_ERRORS = new Set([
  'error',
  'auth_error',
  'quota_exceeded',
  'commit_throttled',
  'unaccepted_terms',
  'rate_limited',
  'queue_overflow',
  'resource_exhausted',
  'session_time_limit_exceeded',
  'input_error',
  'invalid_request',
  'chunk_size_exceeded',
  'transcriber_error',
])

/** How long to wait for the last words to settle once you stop, before taking what's shown. */
const SETTLE_MS = 3_000

/**
 * ElevenLabs' live transcription (Scribe v2 Realtime) over its WebSocket:
 * https://elevenlabs.io/docs/api-reference/speech-to-text/v-1-speech-to-text-realtime. 16 kHz PCM
 * goes as base64 in JSON messages. A `partial_transcript` is the whole of the words since the last
 * settled run, so it replaces the tentative rest; a `committed_transcript` settles them. Voice
 * activity detection (`commit_strategy=vad`) settles each run when you pause, so the words firm up
 * as you go rather than only at the end. On stop, a last `commit` settles what's left.
 *
 * The key goes in a header, which a standard WebSocket can't send, so it buys a single-use token
 * first (good for one connection, for 15 minutes) and connects with that. Logged by the minute of
 * sound sent.
 */
export function elevenLabsRecogniser(
  key: string,
  log: LogUsage,
  options: {
    /** An identifier like `en_GB`, or null to let it tell. */
    language?: string | null
    chatId?: string
    now?: () => number
    fetch?: typeof globalThis.fetch
    connect?: (url: string) => Socket
  } = {},
): LiveRecogniser {
  const rate = 16_000
  const fetch = options.fetch ?? globalThis.fetch
  const connect = options.connect ?? ((url) => new WebSocket(url) as unknown as Socket)
  return {
    rate,
    async run(audio, onHeard, signal) {
      const token = await scribeToken(key, fetch, signal)
      const url = new URL('wss://api.elevenlabs.io/v1/speech-to-text/realtime')
      url.searchParams.set('model_id', SCRIBE_LIVE_MODEL)
      url.searchParams.set('audio_format', `pcm_${rate}`)
      url.searchParams.set('commit_strategy', 'vad')
      // ISO 639-1, the first part of the Mac's identifier.
      if (options.language) url.searchParams.set('language_code', options.language.split(/[_-]/)[0]!.toLowerCase())
      url.searchParams.set('token', token)
      let bytes = 0
      let said = ''
      let tentative = ''
      const socket = connect(url.toString())
      try {
        await new Promise<void>((resolve, reject) => {
          let stopping = false
          let settle: ReturnType<typeof setTimeout> | undefined
          const finish = () => {
            clearTimeout(settle)
            resolve()
          }
          const fail = (error: Error) => {
            clearTimeout(settle)
            reject(error)
          }
          signal.addEventListener('abort', () => fail(new DOMException('Stopped', 'AbortError')), { once: true })
          const send = (pcm: Uint8Array, commit = false) =>
            socket.send(
              JSON.stringify({
                message_type: 'input_audio_chunk',
                audio_base_64: Buffer.from(pcm).toString('base64'),
                commit,
                sample_rate: rate,
              }),
            )
          const pump = async () => {
            for await (const pcm of audio as unknown as AsyncIterable<Uint8Array>) {
              if (signal.aborted) return
              bytes += pcm.byteLength
              send(pcm)
            }
            stopping = true
            // Nothing left unsettled: done. Otherwise settle it, and take what's shown if that's slow.
            if (!tentative.trim()) return finish()
            send(new Uint8Array(), true)
            settle = setTimeout(finish, SETTLE_MS)
          }
          socket.addEventListener('message', ({ data }) => {
            let message: { message_type?: string; text?: string; error?: string }
            try {
              message = JSON.parse(String(data))
            } catch {
              return
            }
            const type = message.message_type ?? ''
            if (type === 'session_started') pump().catch(fail)
            else if (type === 'partial_transcript') {
              tentative = latinStops(message.text ?? '')
              onHeard({ said, tentative })
            } else if (type === 'committed_transcript') {
              said = join(said, latinStops(message.text ?? ''))
              tentative = ''
              onHeard({ said, tentative })
              if (stopping) finish()
            } else if (type === 'insufficient_audio_activity') {
              // Silence: nothing to settle.
              if (stopping) finish()
            } else if (SCRIBE_ERRORS.has(type)) fail(scribeError(type, message.error))
          })
          socket.addEventListener('error', () => fail(new Error('Couldn’t reach ElevenLabs to transcribe.')))
          socket.addEventListener('close', () =>
            stopping ? finish() : fail(new Error('ElevenLabs closed the connection before you stopped.')),
          )
        })
      } finally {
        socket.close(1000)
        if (bytes > 0)
          log({
            at: (options.now ?? Date.now)(),
            chatId: options.chatId ?? '',
            kind: 'transcription',
            model: { providerId: 'elevenlabs', modelId: SCRIBE_LIVE_MODEL },
            usage: { inputTokens: 0, outputTokens: 0, audioSeconds: secondsOf(bytes, rate), price: SCRIBE_LIVE_PRICE },
          })
      }
      return join(said, tentative)
    },
  }
}

/**
 * Scribe, guessing the language, can end an English sentence with Chinese and Japanese's full stop
 * (。): its tokens are shared across languages, so a stop is a stop to it. Tried live, every settled
 * run ended so. Only in text with no Chinese or Japanese in it, where it can't be meant.
 */
export const latinStops = (text: string): string =>
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text) ? text : text.replace(/。\s?/g, '. ').trimEnd()

/** A single-use token for one realtime connection, bought with the key. */
async function scribeToken(key: string, fetch: typeof globalThis.fetch, signal: AbortSignal): Promise<string> {
  const response = await fetch('https://api.elevenlabs.io/v1/single-use-token/realtime_scribe', {
    method: 'POST',
    headers: { 'xi-api-key': key },
    signal,
  })
  if (response.status === 401 || response.status === 403) throw scribeError('auth_error')
  if (!response.ok) throw new Error(`ElevenLabs couldn’t start transcribing (${response.status}).`)
  const { token } = (await response.json()) as { token?: string }
  if (!token) throw new Error('ElevenLabs couldn’t start transcribing.')
  return token
}

/** ElevenLabs' reason, as one sentence that says what to do. */
function scribeError(type: string, said?: string): Error {
  if (type === 'auth_error') return new Error('ElevenLabs didn’t accept the key. Check it in Settings → Audio.')
  if (type === 'quota_exceeded') return new Error('Your ElevenLabs account is out of credits.')
  if (type === 'rate_limited' || type === 'queue_overflow' || type === 'resource_exhausted')
    return new Error('ElevenLabs is busy. Try again in a moment.')
  return new Error(`ElevenLabs couldn’t transcribe it${said ? `: ${said}` : ` (${type})`}.`)
}

/** A line the helper's `listen` says. */
export type MacHeard =
  | { type: 'listening'; language: string }
  | { type: 'partial'; text: string }
  | { type: 'final'; text: string }
  | { type: 'done' }

/**
 * Runs the helper's `listen` with `request`, sending it `audio` as it comes, and reads its lines.
 * Injected, so tests don't need the helper.
 */
export type StreamHelper = (
  command: string,
  request: unknown,
  audio: ReadableStream<Uint8Array>,
  signal: AbortSignal,
) => AsyncIterable<Record<string, unknown>>

/**
 * This Mac's live transcription: Apple's SpeechAnalyzer in the helper, given 16 kHz PCM. A `final`
 * settles what it says; a `partial` is the newest words, replaced by the next one.
 */
export function macRecogniser(
  stream: StreamHelper,
  request: { language: string | null; download: boolean },
): LiveRecogniser {
  return {
    rate: 16_000,
    async run(audio, onHeard, signal) {
      let said = ''
      let tentative = ''
      for await (const line of stream('listen', request, audio, signal)) {
        const heard = line as MacHeard
        if (heard.type === 'final') {
          said = join(said, heard.text)
          tentative = ''
        } else if (heard.type === 'partial') tentative = heard.text
        else continue
        onHeard({ said, tentative })
      }
      return join(said, tentative)
    },
  }
}

/** Two runs of words, a space between. */
const join = (a: string, b: string): string => [a.trim(), b.trim()].filter(Boolean).join(' ')
