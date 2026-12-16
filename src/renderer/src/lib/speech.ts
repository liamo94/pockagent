import { useEffect, useState } from 'react'
import { spokenText } from '@shared/spoken'
import { speechChunks, type Reader } from '@shared/speech'
import { toast } from 'sonner'
import { api } from './api'

/**
 * Reading replies aloud (10.4, 12.25), a line at a time (shared/spoken.ts). With one of this Mac's
 * voices, through the browser's speech synthesis, which on macOS is the system's text to speech:
 * free and offline. Or with OpenAI's voice (core/ai/speech.ts): the reply goes in pieces, the first
 * short so it starts soon, and each next piece is made while the one before plays. One reply at a
 * time: starting another stops the first.
 */

export interface ReadWith {
  reader: Reader
  /** A Mac voice by name; null for the one System Settings has. */
  macVoice: string | null
  speed: number
  /** The chat it's in, which OpenAI's use is logged under. */
  chatId?: string
}

let speaking: { id: string; done: () => void; stop?: () => void } | null = null

/** Reads `markdown` aloud as reply `id`; `done` runs when it ends or is stopped. */
export function speak(id: string, markdown: string, done: () => void, how: ReadWith): void {
  stopSpeaking()
  const lines = spokenText(markdown)
  if (lines.length === 0) return done()
  if (how.reader === 'openai') return readWithOpenAI(id, speechChunks(lines), done, how.chatId)
  const voices = speechSynthesis.getVoices()
  const voice = voices.find((v) => v.name === how.macVoice) ?? voices.find((v) => v.default)
  speaking = { id, done }
  lines.forEach((line, i) => {
    const utterance = new SpeechSynthesisUtterance(line)
    if (voice) utterance.voice = voice
    utterance.rate = how.speed
    if (i === lines.length - 1)
      utterance.onend = () => {
        if (speaking?.id !== id) return
        speaking = null
        done()
      }
    speechSynthesis.speak(utterance)
  })
}

function readWithOpenAI(id: string, chunks: string[], done: () => void, chatId?: string): void {
  const audio = new Audio()
  let stopped = false
  const finish = (): void => {
    if (speaking?.id !== id) return
    speaking = null
    done()
  }
  speaking = {
    id,
    done,
    stop: () => {
      stopped = true
      audio.pause()
    },
  }
  const fetch = (i: number) => {
    const piece = api.speech.say(chunks[i]!, chatId)
    // One fetched ahead and never played (it was stopped) mustn't be an unhandled rejection.
    piece.catch(() => {})
    return piece
  }
  void (async () => {
    let next = fetch(0)
    for (let i = 0; i < chunks.length && !stopped; i++) {
      const spoken = await next
      if (stopped) return
      if (i + 1 < chunks.length) next = fetch(i + 1)
      const url = URL.createObjectURL(new Blob([spoken.audio as BlobPart], { type: spoken.mediaType }))
      audio.src = url
      const ended = new Promise<void>((resolve) => {
        audio.onended = () => resolve()
        audio.onpause = () => resolve()
      })
      await audio.play()
      await ended
      URL.revokeObjectURL(url)
    }
  })()
    // Without Electron's prefix: "Reading aloud with OpenAI needs an OpenAI key…"
    .catch((error: Error) => {
      if (!stopped) toast.error(error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
    })
    .finally(finish)
}

/** Stops whatever's being read. */
export function stopSpeaking(): void {
  const was = speaking
  speaking = null
  was?.stop?.()
  speechSynthesis.cancel()
  was?.done()
}

/** This Mac's voices, once the system has listed them (it does so a moment after the page loads). */
export function useMacVoices(): SpeechSynthesisVoice[] {
  const [voices, setVoices] = useState(() => speechSynthesis.getVoices())
  useEffect(() => {
    const update = (): void => setVoices(speechSynthesis.getVoices())
    speechSynthesis.addEventListener('voiceschanged', update)
    update()
    return () => speechSynthesis.removeEventListener('voiceschanged', update)
  }, [])
  return voices
}
