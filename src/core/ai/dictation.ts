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
 * does it with Apple's SpeechAnalyzer (through the helper), OpenAI with gpt-live-transcribe over a
 * WebSocket. The others transcribe the recording when you stop (core/ai/transcription.ts). See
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
