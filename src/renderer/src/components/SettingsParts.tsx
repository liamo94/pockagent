import { type ReactNode, useEffect, useId, useState } from 'react'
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
  icon,
  below = false,
  children,
}: {
  label: string
  hint?: string
  /** Before the label, like a provider's logo (12.8). */
  icon?: ReactNode
  below?: boolean
  children?: ReactNode
}) {
  const id = useId()
  return (
    // ⌘K finds a row by its label to show it (8.15f, shared/setting-entries.ts). A group named by
    // its label, so VoiceOver says which setting a switch or menu is for (12.4).
    <div
      data-setting={label}
      role="group"
      aria-labelledby={`${id}-label`}
      aria-describedby={hint ? `${id}-hint` : undefined}
      className={cn(
        'flex gap-4 px-3.5 py-2.5 compact:py-1.5',
        below ? 'flex-col gap-2' : 'items-center justify-between',
      )}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        {icon && <span className="mt-0.5 flex">{icon}</span>}
        <div className="min-w-0">
          <div id={`${id}-label`}>{label}</div>
          {hint && (
            <div id={`${id}-hint`} className="text-xs text-muted-foreground">
              {hint}
            </div>
          )}
        </div>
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
    <>
      <Button
        size="md"
        // Removing looks the same everywhere: bordered, red text; filled red as it asks (12.4).
        variant={asking ? 'destructive' : 'destructive-outline'}
        onBlur={() => setAsking(false)}
        onClick={() => (asking ? onConfirm() : setAsking(true))}
      >
        {asking ? confirm : label}
      </Button>
      {/* VoiceOver doesn't reread a focused button whose name changes, so the question is said here. */}
      <span className="sr-only" aria-live="polite">
        {asking ? `Press again to confirm: ${confirm}` : ''}
      </span>
    </>
  )
}
