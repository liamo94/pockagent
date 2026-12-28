import { useCallback, useEffect, useRef, useState } from 'react'
import { MicIcon, SquareIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { TOOLBAR_GLYPH, TOOLBAR_ICON } from './composer-toolbar'
import { Spinner } from '@/components/ui/spinner'
import { api } from '@/lib/api'
import { captureLive, startRecording, VOICE_EVENT, type LiveCapture, type Recording } from '@/lib/voice'

/** What's been heard so far as you speak (12.25), or null once it's thrown away. */
export type HeardSoFar = { said: string; tentative: string } | null

/** Electron's prefix off an IPC error, so it reads as the sentence it was. */
const said = (error: unknown): string =>
  (error as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/**
 * Voice input (10.4): click (or ⌘⇧D) to start, again to stop, Esc to throw it away. With this Mac
 * or OpenAI as the transcriber (12.25), the words come into the composer as you speak (`onHeard`);
 * with the others, the recording is transcribed when you stop. Either way, what you said goes to
 * `onText` at the end, where you can fix a word before sending.
 */
export function MicButton({
  chatId,
  onText,
  onHeard,
}: {
  chatId: string | null
  onText: (text: string) => void
  onHeard: (heard: HeardSoFar) => void
}) {
  const [state, setState] = useState<'idle' | 'starting' | 'recording' | 'transcribing'>('idle')
  const [seconds, setSeconds] = useState(0)
  const recording = useRef<Recording | null>(null)
  const live = useRef<{ id: string; capture: LiveCapture; stopHeard: () => void } | null>(null)
  const [holdId] = useState(() => crypto.randomUUID())

  // A restart to update (13.4) waits while this starts (macOS may be asking about the microphone),
  // records or writes out what was said. On the one boolean, so it never lets go in between.
  const busy = state !== 'idle'
  useEffect(() => {
    if (!busy) return
    api.updates.recording(holdId, true)
    return () => api.updates.recording(holdId, false)
  }, [busy, holdId])

  /** Stops listening live, keeping what was heard, or throwing it away. */
  const endLive = useCallback(
    async (keep: boolean): Promise<void> => {
      const current = live.current
      if (!current) return
      live.current = null
      current.capture.stop()
      if (!keep) {
        current.stopHeard()
        onHeard(null)
        await api.voice.cancelListening(current.id)
        return
      }
      setState('transcribing')
      try {
        const text = (await api.voice.stopListening(current.id)).trim()
        current.stopHeard()
        if (text) onText(text)
        else {
          onHeard(null)
          toast('Nothing was heard.')
        }
      } catch (error) {
        current.stopHeard()
        onHeard(null)
        toast.error(said(error))
      } finally {
        setState('idle')
      }
    },
    [onHeard, onText],
  )

  const toggle = useCallback(async (): Promise<void> => {
    if (state === 'recording' && live.current) return endLive(true)
    if (state === 'recording' && recording.current) {
      const current = recording.current
      recording.current = null
      setState('transcribing')
      try {
        const { wav, seconds: length } = await current.stop()
        const input = await api.attachments.transcribe(
          'Voice message.wav',
          wav,
          length,
          chatId ?? '',
          crypto.randomUUID(),
        )
        const text = input.audio?.transcript.trim()
        if (text) onText(text)
        else toast('Nothing was heard.')
      } catch (error) {
        toast.error(said(error))
      } finally {
        setState('idle')
      }
      return
    }
    if (state !== 'idle') return
    setState('starting')
    if (!(await api.voice.allowMicrophone())) {
      toast('pockagent can’t use the microphone', {
        description: 'Allow it in System Settings → Privacy & Security → Microphone.',
      })
      setState('idle')
      return
    }
    try {
      // Live where the transcriber can (12.25), else a recording transcribed at the end.
      const id = crypto.randomUUID()
      const listening = await api.voice.listen(id, chatId ?? undefined)
      if (listening) {
        const stopHeard = api.onEvent((event) => {
          if (event.type === 'heard' && event.id === id) onHeard({ said: event.said, tentative: event.tentative })
        })
        try {
          const capture = await captureLive(listening.rate, (pcm) => void api.voice.hear(id, pcm).catch(() => {}))
          live.current = { id, capture, stopHeard }
        } catch (error) {
          stopHeard()
          void api.voice.cancelListening(id)
          throw error
        }
      } else recording.current = await startRecording()
      setSeconds(0)
      setState('recording')
    } catch (error) {
      toast.error(`Couldn’t start listening: ${said(error)}`)
      setState('idle')
    }
  }, [state, chatId, onText, onHeard, endLive])

  // ⌘⇧D, from the command.
  useEffect(() => {
    const onVoice = (): void => void toggle()
    window.addEventListener(VOICE_EVENT, onVoice)
    return () => window.removeEventListener(VOICE_EVENT, onVoice)
  }, [toggle])

  // While recording: a running time, and Esc throws it away.
  useEffect(() => {
    if (state !== 'recording') return
    const tick = setInterval(() => setSeconds((s) => s + 1), 1000)
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      recording.current?.cancel()
      recording.current = null
      void endLive(false)
      setState('idle')
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      clearInterval(tick)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [state, endLive])

  // Leaving (another chat, closing the quick window) throws away a recording. The words heard so
  // far are the chat's own to put back: no more go to the next one.
  useEffect(
    () => () => {
      recording.current?.cancel()
      recording.current = null
      const current = live.current
      live.current = null
      if (current) {
        current.capture.stop()
        current.stopHeard()
        void api.voice.cancelListening(current.id)
      }
      setState((was) => (was === 'transcribing' ? was : 'idle'))
    },
    [chatId],
  )

  if (state === 'recording')
    return (
      <Button
        type="button"
        variant="ghost"
        size="md"
        aria-label="Stop recording"
        title="Stop and keep what you said (Esc throws it away)"
        className="gap-1.5 text-red-600 dark:text-red-400"
        onClick={() => void toggle()}
      >
        <SquareIcon className="size-3.5 animate-pulse fill-current" />
        <span className="text-xs tabular-nums">
          {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
        </span>
      </Button>
    )
  return (
    <button
      type="button"
      className={TOOLBAR_ICON}
      aria-label={state === 'transcribing' ? 'Writing what you said' : 'Speak a message'}
      title={state === 'transcribing' ? 'Writing what you said…' : 'Speak a message'}
      disabled={state !== 'idle'}
      onClick={() => void toggle()}
    >
      {state === 'idle' ? <MicIcon className={TOOLBAR_GLYPH} /> : <Spinner />}
    </button>
  )
}
