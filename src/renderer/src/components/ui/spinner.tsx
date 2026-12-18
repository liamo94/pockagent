import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'

/**
 * The one spinner (12.5): macOS's eight spokes, in the text colour. It's hidden from VoiceOver
 * unless it has a label, since the text beside it ("Testing…") usually says what's happening.
 * Under Reduce Motion it pulses instead of turning (styles.css). `ring`: a thin ring turning
 * smoothly instead, for a running chat in the chat list and ⌘K (Liam: "i still don't like the
 * spinner").
 */
export function Spinner({
  label,
  variant = 'spokes',
  className,
}: {
  label?: string
  variant?: 'spokes' | 'ring'
  className?: string
}) {
  if (variant === 'ring') {
    return (
      <span
        role={label ? 'img' : undefined}
        aria-label={label}
        aria-hidden={label ? undefined : true}
        className={cn('ring-spinner size-4 shrink-0', className)}
      />
    )
  }
  return (
    <svg
      viewBox="0 0 16 16"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn('spinner size-4 shrink-0', className)}
    >
      {Array.from({ length: 8 }, (_, i) => (
        <line
          key={i}
          x1="8"
          y1="1.5"
          x2="8"
          y2="4.5"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          opacity={1 - i * 0.1}
          transform={`rotate(${-i * 45} 8 8)`}
        />
      ))}
    </svg>
  )
}

/**
 * A spinner and "Loading…" for a list that's on its way, shown only once it's taken 300 ms, so a
 * list read from disk in a moment doesn't flash one.
 */
export function Loading({ label = 'Loading…', className }: { label?: string; className?: string }) {
  const [late, setLate] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), 300)
    return () => clearTimeout(timer)
  }, [])
  return (
    <div
      role="status"
      className={cn(
        'flex items-center justify-center gap-2 px-3 py-6 text-xs text-muted-foreground',
        !late && 'invisible',
        className,
      )}
    >
      <Spinner className="size-3.5" />
      {/* Only once it shows, so the status region's text changes and VoiceOver reads it (12.11). */}
      {late && label}
    </div>
  )
}
