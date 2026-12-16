import type { TranscriptionModelV4 } from '@ai-sdk/provider'
import { transcribe } from 'ai'
import { audioType, countWords, macReadsAudio, MAX_AUDIO_BYTES } from '@shared/audio'
import type { AudioService, Transcriber as TranscriberId } from '@shared/dictation'
import { LOCAL_ONLY } from '@shared/local-only'
import type { AudioInfo, ModelPrice, ModelRef, RequestLabel } from '@shared/types'
import { joinParts, MAX_SPEAKER_SECONDS, speakerTurns, withoutLabels } from './diarization'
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
 * Who transcribes `name` (7.7): the one Settings says, this Mac by default. A service you brought
 * (12.25: ElevenLabs, Deepgram, Groq, your own server) is used when it has its key. The Mac can't
 * read Ogg or WebM, so those go to OpenAI. When the one asked for can't, this Mac does, then OpenAI.
 * Null when none can: not a Mac, or a file it can't read, and no OpenAI key. In local-only mode
 * (7.6) it's always the Mac (or your own server on this Mac), and a file it can't read throws a
 * sentence that says why.
 */
export async function chooseTranscription(
  name: string,
  options: {
    prefer: TranscriberId
    /** This Mac's, or null when it has none (not a Mac). */
    mac: TranscriptionChoice | null
    /** A connected provider's (OpenAI's), or null. */
    provider: () => Promise<TranscriptionChoice | null>
    /** A service you brought, or null without its key. */
    service?: (service: AudioService) => Promise<TranscriptionChoice | null>
    /** Local-only mode is on: only the Mac, or your own server when it's on this Mac. */
    localOnly?: boolean
  },
): Promise<TranscriptionChoice | null> {
  const prefer = options.prefer
  if (prefer !== 'mac' && prefer !== 'openai') {
    const service = (await options.service?.(prefer)) ?? null
    if (service) return service
  }
  const mac = options.mac && macReadsAudio(name) ? options.mac : null
  if (options.localOnly) {
    if (mac) return mac
    throw new Error(
      `This Mac can’t read ${name}, and ${LOCAL_ONLY}, so it can’t go to OpenAI. Save it as M4A or MP3, then attach that.`,
    )
  }
  return prefer === 'openai' ? ((await options.provider()) ?? mac) : (mac ?? (await options.provider()))
}

/** What a transcription says while it works, for the chip that waits on it (7.22). */
export interface TranscriptionWatch {
  /**
   * This Mac is downloading `language` (an identifier like `fr_FR`) from Apple first, once, and
   * null once it has it.
   */
  downloading?: (language: string | null) => void
  /** Sends a provider's requests, so the Transcriber can tell when the audio has all gone. */
  fetch?: typeof globalThis.fetch
}

/**
 * A fetch that calls `sent` once a request's body has all gone to the network (7.22). The body is
 * passed on as a stream, and the last of it being taken is the upload finishing. Before that,
 * stopping means the provider never had the whole audio; after, it may finish and charge for it.
 */
export function watchUpload(sent: () => void): typeof globalThis.fetch {
  return async (input, init) => {
    const request = new Request(input, init)
    if (!request.body) {
      sent()
      return globalThis.fetch(request)
    }
    const body = request.body.pipeThrough(new TransformStream({ flush: () => sent() }))
    return globalThis.fetch(request.url, {
      method: request.method,
      headers: request.headers,
      body,
      signal: request.signal,
      // Node's fetch needs this to send a stream.
      duplex: 'half',
    } as RequestInit)
  }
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
      /**
       * The model to transcribe this file with (chooseTranscription), or null when nothing can,
       * made to tell `watch` how it's going. `chatId` is the chat it's for, '' for a new one, so
       * the chat's own key can do it (8.16a).
       */
      model: (name: string, watch: TranscriptionWatch, chatId: string) => Promise<TranscriptionChoice | null>
      /** Shrinks audio to an M4A at speech quality (macOS's afconvert). */
      shrink: (data: Uint8Array, name: string) => Promise<Uint8Array>
      /** How long audio is (macOS's afinfo), or null when it can't tell. Asked last, when no one else knows. */
      measure?: (data: Uint8Array, name: string) => Promise<number | null>
      /**
       * The model that tells who said what (8.14), for `chatId`: Gemini's, or null when there's no
       * key for one. Throws a sentence when it can't be used (local-only mode).
       */
      speakers?: (chatId: string) => Promise<TranscriptionChoice | null>
      /** Audio cut into M4As of `seconds` each (macOS's avconvert), for speakers in a long recording. */
      split?: (data: Uint8Array, name: string, seconds: number) => Promise<Uint8Array[]>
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
   * neither knows, `measure` asks; a shrunk copy is an M4A, which it can always read. `signal`
   * stops it (7.22), and `downloading` hears when the Mac fetches a language first. Throws a
   * sentence to show you.
   */
  async transcribe(input: {
    name: string
    data: Uint8Array
    seconds: number | null
    chatId: string
    signal?: AbortSignal
    downloading?: (language: string | null) => void
  }): Promise<Transcribed> {
    const { name, signal } = input
    const type = audioType(name)
    if (!type) throw new Error(`${name} isn’t an audio file pockagent can read.`)
    if (input.data.byteLength > MAX_AUDIO_BYTES) throw new Error(`${name} is too large to attach.`)
    let uploaded = false
    const choice = await this.deps.model(
      name,
      {
        ...(input.downloading ? { downloading: input.downloading } : {}),
        fetch: watchUpload(() => (uploaded = true)),
      },
      input.chatId,
    )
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
    signal?.throwIfAborted()

    let result: Awaited<ReturnType<typeof transcribe>>
    try {
      const label: RequestLabel = { kind: 'transcription', chatId: input.chatId, fileName: name }
      const model =
        this.deps.record?.(choice.model, { ref: choice.ref, label, price: choice.price, seconds: input.seconds }) ??
        choice.model
      result = await transcribe({ model, audio: sent.data, ...(signal ? { abortSignal: signal } : {}) })
    } catch (error) {
      if (signal?.aborted) {
        // Stopped once the audio had all gone: the provider may finish and charge for it, so it
        // counts as an estimate, and spending limits don't run low. Before that, nothing went.
        if (uploaded) {
          const seconds = input.seconds ?? (await this.deps.measure?.(sent.data, sent.name)) ?? null
          this.logCall(input.chatId, choice, seconds, true)
        }
        throw new Error(`Stopped transcribing ${name}.`, { cause: error })
      }
      throw new Error(`${name} couldn’t be transcribed. ${describeError(error)}`, { cause: error })
    }
    const seconds =
      input.seconds ?? result.durationInSeconds ?? (await this.deps.measure?.(sent.data, sent.name)) ?? null
    this.logCall(input.chatId, choice, seconds)
    const text = result.text.trim()
    return { text, info: { seconds, words: countWords(text) }, ...sent }
  }

  /**
   * Transcribes audio again, telling who said what (8.14): "Speaker 1: …" a line per turn, by
   * Google's model, for `chatId`. A recording longer than Google labels at once goes in parts
   * (MAX_SPEAKER_SECONDS each), each saying where it starts. `signal` stops it. Resolves to the
   * labelled transcript, with the audio as it was. Throws a sentence to show you.
   */
  async labelSpeakers(input: {
    name: string
    data: Uint8Array
    seconds: number | null
    chatId: string
    signal?: AbortSignal
  }): Promise<Transcribed> {
    const { name, signal } = input
    const type = audioType(name)
    if (!type) throw new Error(`${name} isn’t an audio file pockagent can read.`)
    const choice = await this.deps.speakers?.(input.chatId)
    if (!choice) throw new Error('Add a Gemini key in Settings to tell who said what.')
    let sent = { name, data: input.data, mediaType: type }
    if (choice.maxBytes && sent.data.byteLength > choice.maxBytes) {
      if (!macReadsAudio(name)) throw new Error(`${name} is too big to tell its speakers apart.`)
      // The smaller copy is an M4A, and it's named as one for the Mac's tools that read it next.
      sent = {
        name: name.replace(/\.[^.]+$/, '.m4a'),
        data: await this.deps.shrink(input.data, name),
        mediaType: 'audio/mp4',
      }
    }
    const seconds = input.seconds ?? (await this.deps.measure?.(sent.data, sent.name)) ?? null
    let parts = [sent]
    if (seconds !== null && seconds > MAX_SPEAKER_SECONDS) {
      if (!this.deps.split || !macReadsAudio(name)) {
        throw new Error(`${name} is longer than 15 minutes, so it has to be cut into parts, which only works on a Mac.`)
      }
      parts = (await this.deps.split(sent.data, sent.name, MAX_SPEAKER_SECONDS)).map((data) => ({
        name: sent.name,
        data,
        mediaType: 'audio/mp4',
      }))
    }
    const label: RequestLabel = { kind: 'transcription', chatId: input.chatId, fileName: name }
    const model =
      this.deps.record?.(choice.model, { ref: choice.ref, label, price: choice.price, seconds }) ?? choice.model
    const read: { text: string; speakers: number }[] = []
    // Each part is logged once it's done, so parts paid for before one fails, or you stop it, count.
    const partSeconds = (i: number): number | null =>
      seconds === null ? null : Math.min(MAX_SPEAKER_SECONDS, seconds - i * MAX_SPEAKER_SECONDS)
    for (const [i, part] of parts.entries()) {
      signal?.throwIfAborted()
      let body: unknown
      try {
        // The AI SDK's transcribe() leaves Google's speaker labels out of its result, so this asks
        // the model itself, whose reply keeps the body they're in.
        const result = await model.doGenerate({
          audio: part.data,
          mediaType: part.mediaType,
          providerOptions: { google: { diarization: true } },
          ...(signal ? { abortSignal: signal } : {}),
        })
        body = result.response.body
      } catch (error) {
        if (signal?.aborted) throw new Error(`Stopped telling who said what in ${name}.`, { cause: error })
        throw new Error(`Who said what in ${name} couldn’t be worked out. ${describeError(error)}`, { cause: error })
      }
      this.logCall(input.chatId, choice, parts.length === 1 ? seconds : partSeconds(i))
      const turns = speakerTurns(body)
      if (!turns) throw new Error(`No voices were found in ${name}.`)
      read.push(turns)
    }
    const { text, speakers } = joinParts(read, MAX_SPEAKER_SECONDS)
    return {
      text,
      // The words spoken: "Speaker 1:" and the parts' lines aren't.
      info: { seconds, words: countWords(read.map((part) => withoutLabels(part.text)).join('\n')), speakers },
      name,
      mediaType: type,
      data: input.data,
    }
  }

  private logCall(chatId: string, choice: TranscriptionChoice, seconds: number | null, estimated = false): void {
    this.deps.log({
      at: (this.deps.now ?? Date.now)(),
      chatId,
      kind: 'transcription',
      model: choice.ref,
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        ...(seconds ? { audioSeconds: seconds } : {}),
        ...(choice.price ? { price: choice.price } : {}),
        ...(estimated ? { estimated: true as const } : {}),
      },
    })
  }
}
