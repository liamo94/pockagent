import type { TranscriptionModelV4, TranscriptionModelV4Result } from '@ai-sdk/provider'
import type { AudioService } from '@shared/dictation'
import type { ModelPrice, ModelRef } from '@shared/types'
import type { TranscriptionChoice } from './transcription'

/**
 * Transcription services you bring with your own key (12.25): ElevenLabs' Scribe, Deepgram's
 * Nova-3, Groq's Whisper, or any server that speaks OpenAI's transcription API, like a Whisper on
 * your Mac (whisper.cpp's server, faster-whisper, LocalAI). Each is one HTTP request with the
 * audio, which comes back as text: written here as AI SDK transcription models, so they're used,
 * logged and shrunk like OpenAI's. See docs/concepts/transcription.md.
 */

type Fetch = typeof globalThis.fetch

/** What each service needs: its key, and for your own server, where it is and which model. */
export interface ServiceSignIn {
  key: string | null
  url?: string
  model?: string
}

const asBlob = (audio: Uint8Array | string, mediaType: string): Blob =>
  new Blob([Uint8Array.from(typeof audio === 'string' ? Buffer.from(audio, 'base64') : audio)], { type: mediaType })

/** Extensions for audio types whose subtype isn't one. */
const EXTENSIONS: Record<string, string> = {
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/vnd.wave': 'wav',
  'audio/x-flac': 'flac',
}

/**
 * The file's name, from its type: OpenAI-style servers tell the format by the extension, so an
 * MP3, or the M4A a long recording shrinks to, mustn't go as a .wav.
 */
export const fileNameFor = (mediaType: string): string => {
  const type = mediaType.split(';')[0]!.trim().toLowerCase()
  return `audio.${EXTENSIONS[type] ?? type.split('/')[1]?.replace(/^x-/, '') ?? 'wav'}`
}

/** A transcript with no timings, as these services' plain answers are. */
const result = (modelId: string, text: string, language?: string, seconds?: number): TranscriptionModelV4Result => ({
  text: text.trim(),
  segments: [],
  language,
  durationInSeconds: seconds,
  warnings: [],
  response: { timestamp: new Date(), modelId },
})

/** The service's own words when it says no, else its status. */
export async function failed(name: string, response: Response): Promise<Error> {
  const body = await response.text().catch(() => '')
  let said: string
  try {
    const json = JSON.parse(body) as {
      error?: { message?: string } | string
      detail?: { message?: string } | string
      err_msg?: string
    }
    said =
      (typeof json.error === 'string' ? json.error : json.error?.message) ??
      (typeof json.detail === 'string' ? json.detail : json.detail?.message) ??
      json.err_msg ??
      ''
  } catch {
    said = body.slice(0, 200)
  }
  return new Error(
    response.status === 401 || response.status === 403
      ? `${name} didn’t accept the key. Check it in Settings → Audio.`
      : `${name} couldn’t transcribe it (${response.status})${said ? `: ${said}` : ''}.`,
  )
}

/** Any server with OpenAI's `/audio/transcriptions`: Groq's, or your own. */
export function openAIStyleTranscription(
  name: string,
  base: string,
  modelId: string,
  key: string | null,
  fetch: Fetch = globalThis.fetch,
): TranscriptionModelV4 {
  return {
    specificationVersion: 'v4',
    provider: name,
    modelId,
    async doGenerate({ audio, mediaType, abortSignal }) {
      const form = new FormData()
      form.append('file', asBlob(audio, mediaType), fileNameFor(mediaType))
      form.append('model', modelId)
      form.append('response_format', 'json')
      const response = await fetch(`${base.replace(/\/+$/, '')}/audio/transcriptions`, {
        method: 'POST',
        body: form,
        ...(key && { headers: { Authorization: `Bearer ${key}` } }),
        ...(abortSignal && { signal: abortSignal }),
      }).catch((error: Error) => {
        throw new Error(`${name} couldn’t be reached at ${base}: ${error.message}`)
      })
      if (!response.ok) throw await failed(name, response)
      const body = (await response.json()) as { text?: string; language?: string; duration?: number }
      return result(modelId, body.text ?? '', body.language, body.duration)
    },
  }
}

const SCRIBE_MODEL = 'scribe_v2'

/**
 * ElevenLabs' Scribe: https://elevenlabs.io/docs/api-reference/speech-to-text/convert. Version 2,
 * the one its docs show; they no longer mention version 1.
 */
export function elevenLabsTranscription(key: string, fetch: Fetch = globalThis.fetch): TranscriptionModelV4 {
  return {
    specificationVersion: 'v4',
    provider: 'elevenlabs',
    modelId: SCRIBE_MODEL,
    async doGenerate({ audio, mediaType, abortSignal }) {
      const form = new FormData()
      form.append('model_id', SCRIBE_MODEL)
      form.append('file', asBlob(audio, mediaType), fileNameFor(mediaType))
      const response = await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
        method: 'POST',
        body: form,
        headers: { 'xi-api-key': key },
        ...(abortSignal && { signal: abortSignal }),
      })
      if (!response.ok) throw await failed('ElevenLabs', response)
      const body = (await response.json()) as { text?: string; language_code?: string }
      return result(SCRIBE_MODEL, body.text ?? '', body.language_code)
    },
  }
}

/** Deepgram's Nova-3, sent the audio itself: https://developers.deepgram.com/reference/speech-to-text/listen-pre-recorded */
export function deepgramTranscription(key: string, fetch: Fetch = globalThis.fetch): TranscriptionModelV4 {
  return {
    specificationVersion: 'v4',
    provider: 'deepgram',
    modelId: 'nova-3',
    async doGenerate({ audio, mediaType, abortSignal }) {
      const response = await fetch(
        'https://api.deepgram.com/v1/listen?model=nova-3&smart_format=true&detect_language=true',
        {
          method: 'POST',
          body: asBlob(audio, mediaType),
          headers: { Authorization: `Token ${key}`, 'Content-Type': mediaType },
          ...(abortSignal && { signal: abortSignal }),
        },
      )
      if (!response.ok) throw await failed('Deepgram', response)
      const body = (await response.json()) as {
        metadata?: { duration?: number }
        results?: { channels?: { detected_language?: string; alternatives?: { transcript?: string }[] }[] }
      }
      const channel = body.results?.channels?.[0]
      return result(
        'nova-3',
        channel?.alternatives?.[0]?.transcript ?? '',
        channel?.detected_language,
        body.metadata?.duration,
      )
    },
  }
}

/** ElevenLabs' realtime Scribe (core/ai/dictation.ts), by the minute: $0.22 an hour. */
export const SCRIBE_LIVE_PRICE: ModelPrice = { input: 0, output: 0, audioMinute: 0.22 / 60 }

/** By the minute of audio, as each service says (12.25). Your own server is free. */
const PRICES: Record<Exclude<AudioService, 'custom'>, ModelPrice> = {
  elevenlabs: { input: 0, output: 0, audioMinute: 0.2 / 60 },
  deepgram: { input: 0, output: 0, audioMinute: 0.0043 },
  groq: { input: 0, output: 0, audioMinute: 0.04 / 60 },
}

/** Groq's Whisper, the fast one. */
const GROQ_MODEL = 'whisper-large-v3-turbo'

/** The service's model, with what to log its calls under. Null without a key (or, for your own server, an address). */
export function serviceTranscription(
  service: AudioService,
  signIn: ServiceSignIn,
  fetch: Fetch = globalThis.fetch,
): TranscriptionChoice | null {
  const choice = (model: TranscriptionModelV4, price?: ModelPrice): TranscriptionChoice => {
    const ref: ModelRef = { providerId: service, modelId: model.modelId }
    return { model, ref, ...(price && { price }), maxBytes: 25 * 1024 * 1024 }
  }
  if (service === 'custom') {
    if (!signIn.url) return null
    return choice(openAIStyleTranscription('Your server', signIn.url, signIn.model || 'whisper-1', signIn.key, fetch))
  }
  if (!signIn.key) return null
  if (service === 'groq')
    return choice(
      openAIStyleTranscription('Groq', 'https://api.groq.com/openai/v1', GROQ_MODEL, signIn.key, fetch),
      PRICES.groq,
    )
  if (service === 'elevenlabs') return choice(elevenLabsTranscription(signIn.key, fetch), PRICES.elevenlabs)
  return choice(deepgramTranscription(signIn.key, fetch), PRICES.deepgram)
}
