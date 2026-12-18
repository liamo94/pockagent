import type { SpeechModelV4 } from '@ai-sdk/provider'
import { experimental_generateSpeech as generateSpeech } from 'ai'
import { spokenSeconds } from '@shared/speech'
import type { ModelPrice, ModelRef } from '@shared/types'
import type { LogUsage } from './usage-meter'

/**
 * Text to speech (12.25): text in, audio out, from a model made only for that, the opposite of
 * transcription. pockagent reads replies with one of this Mac's voices (in the window, through the
 * system's speech synthesis), or with OpenAI's Realtime voice on your key, which sounds more like a
 * person and costs about 2.5 cents a minute. A reply goes a few lines at a time, so the first
 * audio is back in a second or two and the next piece is made while it plays. See
 * docs/concepts/speech.md.
 */

/** A speech model you can use, with what to log its calls under. */
export interface SpeechChoice {
  model: SpeechModelV4
  ref: ModelRef
  price?: ModelPrice
}

export interface SpokenAudio {
  audio: Uint8Array
  /** `audio/wav` from OpenAI's Realtime voice. */
  mediaType: string
}

export class Reader {
  constructor(
    private readonly deps: {
      model: () => Promise<SpeechChoice | null>
      log: LogUsage
      now?: () => number
    },
  ) {}

  /**
   * `text` as speech in `voice` at `speed`, logged under `chatId` by the audio's length, which is
   * estimated from its words: the provider doesn't say. Throws a sentence when there's no model.
   */
  async say(
    text: string,
    options: { voice: string; speed: number; chatId?: string; signal?: AbortSignal },
  ): Promise<SpokenAudio> {
    const choice = await this.deps.model()
    if (!choice) throw new Error('Reading aloud with OpenAI needs an OpenAI key. Add one in Settings → Providers.')
    const { audio } = await generateSpeech({
      model: choice.model,
      text,
      voice: options.voice,
      speed: options.speed,
      outputFormat: 'wav',
      ...(options.signal && { abortSignal: options.signal }),
    })
    this.deps.log({
      at: (this.deps.now ?? Date.now)(),
      chatId: options.chatId ?? '',
      kind: 'speech',
      model: choice.ref,
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        audioSeconds: spokenSeconds(text, options.speed),
        ...(choice.price && { price: choice.price }),
        estimated: true,
      },
    })
    return { audio: audio.uint8Array, mediaType: audio.mediaType || 'audio/wav' }
  }
}
