import { useEffect, useState } from 'react'
import { formatSeconds } from '@shared/format'
import type { ModelRef, ReasoningPart } from '@shared/types'
import { modelName } from '@/lib/format'
import { useStore } from '@/lib/store'

/** Claude Code takes about 1.5 s to start (DECISIONS), so its first words wait with a reason. */
export function useStartingLabel(model: ModelRef | null | undefined): string | undefined {
  const replier = useStore((s) => s.providers.find((p) => p.id === model?.providerId))
  return replier?.auth === 'cli' ? `Starting ${replier.kindName}…` : undefined
}

/** Whole seconds since `since`, ticking, once there are at least `after` of them; null before that. */
export function useElapsed(since: number | undefined, after: number): number | null {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (since === undefined) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [since])
  if (since === undefined) return null
  const seconds = Math.floor((now - since) / 1000)
  return seconds >= after ? seconds : null
}

/**
 * The wait before a reply's first words (12.13): one shimmering line that says what it's waiting
 * for, "Waiting for Sonnet 5.5…", "Starting Claude Code…", or "Thinking…" once the model reasons
 * (`thought`), and how long it's been once that's worth saying. The seconds aren't read out, or
 * VoiceOver would count along; ReplyAnnouncer says the rest.
 */
export function Waiting({
  model,
  since,
  thought,
}: {
  model: ModelRef | null | undefined
  since: number | undefined
  thought?: ReasoningPart
}) {
  const starting = useStartingLabel(model)
  const name = useStore((s) => (model ? modelName(s.models, model) : null))
  const seconds = useElapsed(thought ? (thought.startedAt ?? since) : since, thought ? 3 : 5)
  const label = thought ? 'Thinking…' : (starting ?? (name ? `Waiting for ${name}…` : 'Waiting…'))
  return (
    // Not a live region: ReplyAnnouncer says what it waits for, once (12.27).
    <div className="flex items-center gap-1.5 py-1.5 text-xs">
      <span className="shimmer">{label}</span>
      {seconds !== null && (
        <span aria-hidden className="text-muted-foreground tabular-nums">
          {formatSeconds(seconds * 1000)}
        </span>
      )}
    </div>
  )
}
