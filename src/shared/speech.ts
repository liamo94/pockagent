/**
 * Reading replies aloud (10.4, 12.25): with one of this Mac's voices, free and offline, or with
 * OpenAI's speech model on your key. See docs/concepts/speech.md.
 */

export type Reader = 'mac' | 'openai'

export const READERS: Record<Reader, string> = { mac: 'This Mac', openai: 'OpenAI' }

/**
 * The Realtime API's voices (gpt-realtime-2.1-mini). gpt-4o-mini-tts's Fable, Nova and Onyx went with
 * it: a setting still on one falls back to Coral (shared/settings.ts).
 */
export const OPENAI_VOICES = [
  'alloy',
  'ash',
  'ballad',
  'cedar',
  'coral',
  'echo',
  'marin',
  'sage',
  'shimmer',
  'verse',
] as const
export type OpenAIVoice = (typeof OPENAI_VOICES)[number]

/** How fast it reads, as a multiple of the voice's own pace. */
export const READ_SPEEDS = [0.8, 0.9, 1, 1.1, 1.25, 1.5] as const

export const speedName = (speed: number): string => (speed === 1 ? 'Normal' : `${speed}×`)

/** What reading a line or two of a reply sounds like, for Try it. */
export const TRY_IT = 'This is how replies will sound when pockagent reads them aloud.'

/**
 * A reply's spoken lines (shared/spoken.ts) in pieces for a speech model: whole lines, up to about
 * `most` characters each, so the first piece comes back quickly and the next is fetched while it
 * plays. A line longer than that goes alone.
 */
export function speechChunks(lines: string[], most = 600): string[] {
  const chunks: string[] = []
  for (const line of lines) {
    const last = chunks.at(-1)
    // The first piece stays short, so reading starts sooner.
    const room = chunks.length === 1 ? most / 3 : most
    if (last !== undefined && last.length + line.length + 1 <= room) chunks[chunks.length - 1] = `${last} ${line}`
    else chunks.push(line)
  }
  return chunks
}

/** About how long `text` takes to say, in seconds: 150 words a minute, at `speed`. */
export const spokenSeconds = (text: string, speed = 1): number =>
  Math.max(1, Math.round((text.split(/\s+/).filter(Boolean).length / 2.5) * 10) / 10 / speed)
