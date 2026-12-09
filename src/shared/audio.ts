import type { AudioInfo, ModelPrice } from './types'

/**
 * Audio: transcribed into text when you attach it (core/ai/transcription.ts), since none of our
 * chat models hear audio. The model gets the transcript; the audio is kept for opening later. See
 * docs/concepts/transcription.md.
 */

/** What can be attached, by extension: every format OpenAI's transcription endpoint takes, apart from video. */
export const AUDIO_TYPES: Record<string, string> = {
  mp3: 'audio/mpeg',
  mpga: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  aac: 'audio/aac',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  webm: 'audio/webm',
}

/** Formats macOS reads, to shrink (`afconvert`) or transcribe (7.7); Ogg and WebM it can't. */
const MAC_READS = new Set(['mp3', 'mpga', 'm4a', 'wav', 'aac', 'flac'])

const extensionOf = (name: string): string => /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''

/** An audio file's media type from its name, or null when it isn't audio we take. */
export const audioType = (name: string): string | null => AUDIO_TYPES[extensionOf(name)] ?? null

/** Whether macOS reads it: whether a file too big to send can be shrunk first, and this Mac can transcribe it. */
export const macReadsAudio = (name: string): boolean => MAC_READS.has(extensionOf(name))

/** How long a recording is, from what macOS's `afinfo` printed about it ("estimated duration: 61.5 sec"). */
export function afinfoSeconds(output: string): number | null {
  const seconds = Number(/estimated duration: ([\d.]+) sec/.exec(output)?.[1])
  return seconds > 0 ? seconds : null
}

/** The most OpenAI takes in one request. Bigger files are shrunk to speech quality first. */
export const MAX_TRANSCRIBE_BYTES = 25 * 1024 * 1024
/** The most you can attach. Shrunk, that's still a couple of hours of speech. */
export const MAX_AUDIO_BYTES = 200 * 1024 * 1024

/**
 * The model that transcribes, and its price. models.dev doesn't list transcription models, so the
 * price is OpenAI's, by the minute of audio: https://developers.openai.com/api/docs/models/gpt-transcribe
 */
export const TRANSCRIPTION_MODEL = 'gpt-transcribe'
export const TRANSCRIPTION_PRICE: ModelPrice = { input: 0, output: 0, audioMinute: 0.0045 }

/** "3:12", "1:04:30". */
export function formatDuration(seconds: number): string {
  const total = Math.round(seconds)
  const [h, m, s] = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60]
  const pad = (n: number): string => String(n).padStart(2, '0')
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
}

/** A short description for a chip: "3:12 · 450 words", or just the words when the length isn't known. */
export function audioSummary(info: AudioInfo): string {
  const words = `${info.words.toLocaleString('en-US')} ${info.words === 1 ? 'word' : 'words'}`
  return info.seconds ? `${formatDuration(info.seconds)} · ${words}` : words
}

export const countWords = (text: string): number => text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0
