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

/**
 * Videos whose soundtrack macOS takes out (`avconvert`), to transcribe like audio (8.13). A WebM
 * video is audio as far as transcription goes, so it's in AUDIO_TYPES.
 */
export const VIDEO_TYPES: Record<string, string> = { mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/x-m4v' }

/** A video's media type from its name, or null when it isn't one whose sound pockagent takes out. */
export const videoType = (name: string): string | null => VIDEO_TYPES[extensionOf(name)] ?? null

/** Other video formats, which get a tip rather than an error about text files. */
const OTHER_VIDEO = new Set(['mkv', 'avi', 'wmv', 'flv', 'mpg', 'mpeg', '3gp', 'ts', 'mts', 'm2ts', 'ogv'])

/** What to say about a video in a format macOS can't take the sound out of, or null. */
export const videoTip = (name: string): string | null =>
  OTHER_VIDEO.has(extensionOf(name))
    ? `pockagent transcribes the sound of .mp4, .mov and .m4v videos. Save ${name} as one of those, then attach that.`
    : null

/** What a video's soundtrack is kept as: "Call.mov" is "Call.m4a". */
export const soundtrackName = (name: string): string => `${name.replace(/\.[^.]+$/, '') || 'Video'}.m4a`

/**
 * The most of a video sent from the window as bytes, when it has no path on disk (a paste). One
 * with a path is read by main from there, whatever its size.
 */
export const MAX_VIDEO_BYTES = 500 * 1024 * 1024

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

/**
 * The model that tells who said what (8.14), and its price: Google's, priced by the token, about
 * $0.0032 a minute of speech ($0.0019 for the audio and $0.0013 for the text, at its own reckoning
 * of 25 audio tokens a second and 175 words' tokens a minute): https://ai.google.dev/gemini-api/docs/pricing
 */
export const SPEAKERS_MODEL = 'gemini-transcribe-1'
export const SPEAKERS_PRICE: ModelPrice = { input: 0, output: 0, audioMinute: 0.0032 }

/** "3:12", "1:04:30". */
export function formatDuration(seconds: number): string {
  const total = Math.round(seconds)
  const [h, m, s] = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60]
  const pad = (n: number): string => String(n).padStart(2, '0')
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
}

/**
 * A short description for a chip: "3:12 · 450 words", or just the words when the length isn't
 * known, and "· from video" for a video's soundtrack (8.13).
 */
export function audioSummary(info: AudioInfo): string {
  const words = `${info.words.toLocaleString('en-US')} ${info.words === 1 ? 'word' : 'words'}`
  const summary = info.seconds ? `${formatDuration(info.seconds)} · ${words}` : words
  const speakers = info.speakers ? ` · ${info.speakers} ${info.speakers === 1 ? 'speaker' : 'speakers'}` : ''
  return `${summary}${speakers}${info.video ? ' · from video' : ''}`
}

/**
 * A transcript that says who said what (8.14) with the names you gave its speakers: "Speaker 1:"
 * at the start of a line becomes "Sam:". The labels are kept as they came, so names can change.
 */
export function namedTranscript(text: string, names: Record<number, string> | undefined): string {
  if (!names) return text
  return text.replace(/^Speaker (\d+):/gm, (label, n: string) => {
    const name = names[Number(n)]?.trim()
    return name ? `${name}:` : label
  })
}

export const countWords = (text: string): number => text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0
