import type { TranscriptionModelV4 } from '@ai-sdk/provider'
import { transcribe } from 'ai'
import { audioType, countWords, macReadsAudio, MAX_AUDIO_BYTES } from '@shared/audio'
import { LOCAL_ONLY } from '@shared/local-only'
import type { AudioInfo, ModelPrice, ModelRef, RequestLabel } from '@shared/types'
import { describeError } from './errors'
import type { LogUsage } from './usage-meter'

/**
 * Transcription: speech in, text out, from a model made only for that. Chat models like Claude
 * don't hear audio, so an audio file is turned into text when you attach it, and the chat model
 * reads the transcript like any text file. A transcription model has its own AI SDK type and call
 * (`transcribe`), and is priced by the minute of audio rather than by the token. See
 * docs/concepts/transcription.md.
 */

/** A transcription model you can use, with what to log its calls under. */
export interface TranscriptionChoice {
  model: TranscriptionModelV4
  ref: ModelRef
  price?: ModelPrice
  /** The most it takes in one request (OpenAI's 25 MB): bigger audio is shrunk first. None for no limit. */
  maxBytes?: number
}

/**
 * Who transcribes `name` (7.7): this Mac, unless Settings says OpenAI. The Mac can't read Ogg or
 * WebM, so those go to OpenAI. Either way, when the one asked for can't, the other does. Null when
 * neither can: not a Mac, or a file it can't read, and no OpenAI key. In local-only mode (7.6) it's
 * always the Mac, and a file it can't read throws a sentence that says why.
 */
export async function chooseTranscription(
  name: string,
  options: {
    prefer: 'mac' | 'openai'
    /** This Mac's, or null when it has none (not a Mac). */
    mac: TranscriptionChoice | null
    /** A connected provider's (OpenAI's), or null. */
    provider: () => Promise<TranscriptionChoice | null>
    /** Local-only mode is on: only the Mac. */
    localOnly?: boolean
  },
): Promise<TranscriptionChoice | null> {
  const mac = options.mac && macReadsAudio(name) ? options.mac : null
  if (options.localOnly) {
    if (mac) return mac
    throw new Error(
      `This Mac can’t read ${name}, and ${LOCAL_ONLY}, so it can’t go to OpenAI. Save it as M4A or MP3, then attach that.`,
    )
  }
  return options.prefer === 'openai' ? ((await options.provider()) ?? mac) : (mac ?? (await options.provider()))
}

export interface Transcribed {
  text: string
  info: AudioInfo
  /** The audio to keep: the file itself, or the smaller copy that was sent when it had to shrink. */
  name: string
  mediaType: string
  data: Uint8Array
}

export class Transcriber {
  constructor(
    private deps: {
      /** The model to transcribe this file with (chooseTranscription), or null when nothing can. */
      model: (name: string) => Promise<TranscriptionChoice | null>
      /** Shrinks audio to an M4A at speech quality (macOS's afconvert). */
      shrink: (data: Uint8Array, name: string) => Promise<Uint8Array>
      /** How long audio is (macOS's afinfo), or null when it can't tell. Asked last, when no one else knows. */
      measure?: (data: Uint8Array, name: string) => Promise<number | null>
      /** Wraps the model so the inspector records the call, when Record requests is on (RequestRecorder). */
      record?: (
        model: TranscriptionModelV4,
        info: { ref: ModelRef; label: RequestLabel; price?: ModelPrice; seconds?: number | null },
      ) => TranscriptionModelV4
      log: LogUsage
      now?: () => number
    },
  ) {}

  /**
   * Transcribes an audio file you're attaching, for `chatId` ('' for a new chat). `seconds` is how
   * long it is, as the UI read it; the model doesn't always say, and the price depends on it. When
   * neither knows, `measure` asks; a shrunk copy is an M4A, which it can always read. Throws a
   * sentence to show you.
   */
  async transcribe(input: {
    name: string
    data: Uint8Array
    seconds: number | null
    chatId: string
  }): Promise<Transcribed> {
    const { name } = input
    const type = audioType(name)
    if (!type) throw new Error(`${name} isn’t an audio file pockagent can read.`)
    if (input.data.byteLength > MAX_AUDIO_BYTES) throw new Error(`${name} is too large to attach.`)
    const choice = await this.deps.model(name)
    if (!choice) {
      throw new Error(
        macReadsAudio(name)
          ? 'Add an OpenAI key in Settings to transcribe audio.'
          : `This Mac can’t read ${name}. Save it as M4A or MP3, or add an OpenAI key in Settings.`,
      )
    }
    let sent = { name, mediaType: type, data: input.data }
    if (choice.maxBytes && sent.data.byteLength > choice.maxBytes) {
      if (!macReadsAudio(name)) throw new Error(`${name} is over 25 MB. Save it as M4A or MP3, then attach that.`)
      const data = await this.deps.shrink(input.data, name)
      if (data.byteLength > choice.maxBytes) {
        throw new Error(`${name} is too long to transcribe. Up to about two hours of audio works.`)
      }
      sent = { name: name.replace(/\.[^.]+$/, '.m4a'), mediaType: 'audio/mp4', data }
    }

    let result: Awaited<ReturnType<typeof transcribe>>
    try {
      const label: RequestLabel = { kind: 'transcription', chatId: input.chatId, fileName: name }
      const model =
        this.deps.record?.(choice.model, { ref: choice.ref, label, price: choice.price, seconds: input.seconds }) ??
        choice.model
      result = await transcribe({ model, audio: sent.data })
    } catch (error) {
      throw new Error(`${name} couldn’t be transcribed. ${describeError(error)}`, { cause: error })
    }
    const seconds =
      input.seconds ?? result.durationInSeconds ?? (await this.deps.measure?.(sent.data, sent.name)) ?? null
    this.deps.log({
      at: (this.deps.now ?? Date.now)(),
      chatId: input.chatId,
      kind: 'transcription',
      model: choice.ref,
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        ...(seconds ? { audioSeconds: seconds } : {}),
        ...(choice.price ? { price: choice.price } : {}),
      },
    })
    const text = result.text.trim()
    return { text, info: { seconds, words: countWords(text) }, ...sent }
  }
}
