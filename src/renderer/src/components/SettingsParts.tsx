import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/** The pieces Settings is built from, shared by its sections in other files. */

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section data-section={title} className="flex flex-col gap-2">
      <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{title}</h2>
      <div className="flex flex-col divide-y rounded-xl border bg-card">{children}</div>
    </section>
  )
}

/**
 * A setting: its label and hint, with its control beside them, or `below` them for a row of
 * buttons that would squeeze the hint in the small window.
 */
export function Row({
  label,
  hint,
  below = false,
  children,
}: {
  label: string
  hint?: string
  below?: boolean
  children?: ReactNode
}) {
  return (
    // ⌘K finds a row by its label to show it (8.15f, shared/setting-entries.ts).
    <div
      data-setting={label}
      className={cn('flex gap-4 px-3.5 py-2.5', below ? 'flex-col gap-2' : 'items-center justify-between')}
    >
      <div className="min-w-0">
        <div>{label}</div>
        {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

/** For things that are hard to undo: the first click asks, the second does it. */
export function ConfirmButton({
  label,
  confirm,
  onConfirm,
}: {
  label: string
  confirm: string
  onConfirm: () => void
}) {
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    if (!asking) return
    const timer = setTimeout(() => setAsking(false), 3000)
    return () => clearTimeout(timer)
  }, [asking])
  return (
    <Button
      size="sm"
      variant={asking ? 'destructive' : 'ghost'}
      className={cn(!asking && 'text-destructive')}
      onBlur={() => setAsking(false)}
      onClick={() => (asking ? onConfirm() : setAsking(true))}
    >
      {asking ? confirm : label}
    </Button>
  )
}
