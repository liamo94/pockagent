import { useEffect, useRef, useState } from 'react'
import { useCurrentMessages } from '@/lib/store'

/**
 * Says when the open chat's reply finishes, stops or fails, through a polite live region (12.11),
 * so VoiceOver users know it's done without hearing every word stream in. Only a reply you watched
 * stream: opening a chat with an old error says nothing.
 */
export function ReplyAnnouncer() {
  const last = useCurrentMessages().at(-1)
  const reply = last?.role === 'assistant' ? last : null
  const id = reply?.id
  const status = reply?.status
  const error = reply?.error
  const [said, setSaid] = useState('')
  const before = useRef<{ id: string; status: string } | null>(null)
  useEffect(() => {
    const was = before.current
    before.current = id && status ? { id, status } : null
    if (!id || was?.id !== id || was.status !== 'streaming' || status === 'streaming') return
    setSaid(
      status === 'error'
        ? `Reply failed. ${error ?? ''}`
        : status === 'stopped'
          ? 'Reply stopped.'
          : 'Reply finished.',
    )
    // Cleared again, so the next reply's words are a change VoiceOver reads.
    const timer = setTimeout(() => setSaid(''), 2000)
    return () => clearTimeout(timer)
  }, [id, status, error])
  return (
    <div role="status" aria-live="polite" className="sr-only">
      {said}
    </div>
  )
}
