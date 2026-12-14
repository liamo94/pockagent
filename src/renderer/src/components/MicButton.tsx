import { useCallback, useEffect, useRef, useState } from 'react'
import { LoaderCircleIcon, MicIcon, SquareIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { startRecording, VOICE_EVENT, type Recording } from '@/lib/voice'

/**
 * Voice input (10.4): click (or ⌘⇧D) to start, again to stop, Esc to throw it away. What you said
 * is transcribed by the transcriber Settings → Audio picks, as an attached recording is, and handed
 * to `onText` for the composer, where you can fix a word before sending.
 */
export function MicButton({ chatId, onText }: { chatId: string | null; onText: (text: string) => void }) {
  const [state, setState] = useState<'idle' | 'starting' | 'recording' | 'transcribing'>('idle')
  const [seconds, setSeconds] = useState(0)
  const recording = useRef<Recording | null>(null)

  const toggle = useCallback(async (): Promise<void> => {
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
        toast.error((error as Error).message)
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
      recording.current = await startRecording()
      setSeconds(0)
      setState('recording')
    } catch (error) {
      toast.error(`Couldn’t start recording: ${(error as Error).message}`)
      setState('idle')
    }
  }, [state, chatId, onText])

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
      setState('idle')
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      clearInterval(tick)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [state])

  // Leaving (another chat, closing the quick window) throws away a recording.
  useEffect(() => () => recording.current?.cancel(), [])

  if (state === 'recording')
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-label="Stop recording"
        title="Stop and write what you said (Esc throws it away)"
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
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="size-7 text-muted-foreground"
      aria-label={state === 'transcribing' ? 'Writing what you said' : 'Speak a message'}
      title={state === 'transcribing' ? 'Writing what you said…' : 'Speak a message'}
      disabled={state !== 'idle'}
      onClick={() => void toggle()}
    >
      {state === 'idle' ? <MicIcon className="size-4" /> : <LoaderCircleIcon className="size-4 animate-spin" />}
    </Button>
  )
}
