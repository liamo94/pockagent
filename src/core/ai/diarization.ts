import { formatDuration } from '@shared/audio'

/**
 * Diarization: telling voices apart. A transcription model hears words; this also says which voice
 * said each one, "Speaker 1" and "Speaker 2", without knowing who they are. OpenAI's models stopped
 * doing it (their last one shuts in February 2027), so it's Google's, asked for who said what
 * (8.14). It labels each stretch of speech with a speaker (`spk:0`) in its reply, which the AI
 * SDK's transcript leaves out, so the reply is read here. See docs/concepts/transcription.md.
 */

/** The longest stretch Google labels speakers in, in one request. Longer audio goes in parts. */
export const MAX_SPEAKER_SECONDS = 15 * 60

/** One stretch of speech and its voice, as Google's reply has them. */
interface WordInfo {
  type?: string
  text?: string
  speaker?: string
}

/**
 * A transcript with who said what, from Google's reply: a line per turn, "Speaker 1: …", numbered
 * in the order they first speak, so the first voice is always Speaker 1. Null when the reply says
 * nothing about speakers.
 */
export function speakerTurns(body: unknown): { text: string; speakers: number } | null {
  const steps = (body as { steps?: { content?: { type?: string; annotations?: WordInfo[] }[] }[] } | null)?.steps
  const words = (steps ?? [])
    .flatMap((step) => step.content ?? [])
    .flatMap((content) => content.annotations ?? [])
    .filter((a) => a.type === 'word_info' && a.text?.trim() && a.speaker)
  if (words.length === 0) return null
  const numbers = new Map<string, number>()
  const turns: { speaker: number; text: string }[] = []
  for (const word of words) {
    if (!numbers.has(word.speaker!)) numbers.set(word.speaker!, numbers.size + 1)
    const speaker = numbers.get(word.speaker!)!
    const last = turns.at(-1)
    // Words of one turn join with a space, as they're spoken; a segment already has its spaces.
    if (last?.speaker === speaker) last.text = `${last.text} ${word.text!.trim()}`
    else turns.push({ speaker, text: word.text!.trim() })
  }
  return { text: turns.map((t) => `Speaker ${t.speaker}: ${t.text}`).join('\n'), speakers: numbers.size }
}

/**
 * The parts of a long recording as one transcript: each after a line saying where it starts,
 * since Google numbers speakers afresh in each part, so Speaker 1 in one may be Speaker 2 in the
 * next. One part goes as it is.
 */
export function joinParts(
  parts: { text: string; speakers: number }[],
  partSeconds: number,
): { text: string; speakers: number } {
  if (parts.length === 1) return parts[0]!
  const text = parts
    .map(
      (part, i) =>
        `[Part ${i + 1} of ${parts.length}, from ${formatDuration(i * partSeconds)}${i > 0 ? '; speaker numbers start again' : ''}]\n${part.text}`,
    )
    .join('\n\n')
  return { text, speakers: Math.max(...parts.map((p) => p.speakers)) }
}

/** A transcript from speakerTurns without its "Speaker 1:" labels, for counting its words. */
export const withoutLabels = (text: string): string => text.replace(/^Speaker \d+: /gm, '')
