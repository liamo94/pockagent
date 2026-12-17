/**
 * Who turns what you say, and audio you attach, into text (7.7, 10.4, 12.25): this Mac, OpenAI, or
 * a service you bring with its own key, or any server that speaks OpenAI's transcription API (a
 * Whisper on your Mac, say). This Mac, OpenAI and ElevenLabs write the words as you speak; the rest
 * when you stop. See docs/concepts/transcription.md.
 */

export const TRANSCRIBER_IDS = ['mac', 'openai', 'elevenlabs', 'deepgram', 'groq', 'custom'] as const
export type Transcriber = (typeof TRANSCRIBER_IDS)[number]

/** A transcriber you add a key for here, rather than as a chat provider. */
export type AudioService = 'elevenlabs' | 'deepgram' | 'groq' | 'custom'
export const AUDIO_SERVICES: AudioService[] = ['elevenlabs', 'deepgram', 'groq', 'custom']

export const TRANSCRIBERS: Record<
  Transcriber,
  {
    name: string
    /** What it is and costs, for Settings' hint. */
    about: string
    /** Whether it writes the words as you speak. */
    live: boolean
    /** Where to get a key, for a service. */
    keyUrl?: string
  }
> = {
  mac: { name: 'This Mac', about: 'Free and private, the words as you speak', live: true },
  openai: { name: 'OpenAI', about: 'gpt-live-transcribe, $0.017 a minute, the words as you speak', live: true },
  elevenlabs: {
    name: 'ElevenLabs',
    about: 'Scribe, about $0.22 an hour, the words as you speak',
    live: true,
    keyUrl: 'https://elevenlabs.io/app/settings/api-keys',
  },
  deepgram: {
    name: 'Deepgram',
    about: 'Nova-3, about $0.26 an hour; the words when you stop',
    live: false,
    keyUrl: 'https://console.deepgram.com',
  },
  groq: {
    name: 'Groq',
    about: 'Whisper Large v3 Turbo, about $0.04 an hour; the words when you stop',
    live: false,
    keyUrl: 'https://console.groq.com/keys',
  },
  custom: {
    name: 'Your own server',
    about: 'Any server with OpenAI’s transcription API, like a Whisper on this Mac; the words when you stop',
    live: false,
  },
}
