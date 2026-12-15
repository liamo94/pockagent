import { useEffect, useRef, useState } from 'react'
import { messageText } from '@shared/message-parts'
import { modelName } from '@/lib/format'
import { useCurrentMessages, useStore } from '@/lib/store'
import { useStartingLabel } from './Waiting'

/** A reply this new when it shows is one that's just begun, not one you opened mid-stream. */
const JUST_BEGUN_MS = 3000

/**
 * Says what the open chat's reply is doing, through a polite live region that's always there
 * (12.11, 12.27), so VoiceOver users hear it without every word streaming in: what it waits for as
 * it begins ("Waiting for Sonnet 5.5"), "Thinking" once the model reasons, and when it finishes,
 * stops or fails. Each once. The waiting line on screen isn't a live region of its own: one that
 * appears with its words already in it is often not read. Opening a chat with an old error, or one
 * already replying, says nothing.
 */
export function ReplyAnnouncer() {
  const last = useCurrentMessages().at(-1)
  const reply = last?.role === 'assistant' ? last : null
  const id = reply?.id
  const status = reply?.status
  const error = reply?.error
  const thinking =
    status === 'streaming' && !!reply && !messageText(reply) && reply.parts.some((p) => p.type === 'reasoning')
  const createdAt = reply?.createdAt
  const starting = useStartingLabel(reply?.model)
  const name = useStore((s) => (reply?.model ? modelName(s.models, reply.model) : null))
  const waitingFor = starting ?? (name ? `Waiting for ${name}` : 'Waiting for the reply')
  const [said, setSaid] = useState('')
  const before = useRef<{ id: string; status: string; thinking: boolean } | null>(null)
  useEffect(() => {
    const was = before.current
    before.current = id && status ? { id, status, thinking } : null
    if (!id || !status) return
    const same = was?.id === id
    const fresh = createdAt !== undefined && Date.now() - createdAt < JUST_BEGUN_MS
    const next =
      status === 'streaming' && !same && fresh
        ? waitingFor
        : status === 'streaming' && same && thinking && !was.thinking
          ? 'Thinking'
          : same && was.status === 'streaming' && status !== 'streaming'
            ? status === 'error'
              ? `Reply failed. ${error ?? ''}`
              : status === 'stopped'
                ? 'Reply stopped.'
                : 'Reply finished.'
            : null
    if (!next) return
    setSaid(next)
    // Cleared again, so the next thing said is a change VoiceOver reads.
    const timer = setTimeout(() => setSaid(''), 2000)
    return () => clearTimeout(timer)
  }, [id, status, error, thinking, createdAt, waitingFor])
  return (
    <div role="status" aria-live="polite" className="sr-only">
      {said}
    </div>
  )
}
