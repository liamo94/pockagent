import { spokenText } from '@shared/spoken'

/**
 * Reading replies aloud (10.4) with the Mac's own voices, through the browser's speech synthesis,
 * which on macOS is the system's text-to-speech: free and offline, in the voice set in System
 * Settings → Accessibility → Spoken Content. A line at a time (shared/spoken.ts), since long
 * utterances can stall. One reply at a time: starting another stops the first.
 */

let speaking: { id: string; done: () => void } | null = null

/** Reads `markdown` aloud as reply `id`; `done` runs when it ends or is stopped. */
export function speak(id: string, markdown: string, done: () => void): void {
  stopSpeaking()
  const lines = spokenText(markdown)
  if (lines.length === 0) return done()
  const voice = speechSynthesis.getVoices().find((v) => v.default)
  speaking = { id, done }
  lines.forEach((line, i) => {
    const utterance = new SpeechSynthesisUtterance(line)
    if (voice) utterance.voice = voice
    if (i === lines.length - 1)
      utterance.onend = () => {
        if (speaking?.id !== id) return
        speaking = null
        done()
      }
    speechSynthesis.speak(utterance)
  })
}

/** Stops whatever's being read. */
export function stopSpeaking(): void {
  const was = speaking
  speaking = null
  speechSynthesis.cancel()
  was?.done()
}
