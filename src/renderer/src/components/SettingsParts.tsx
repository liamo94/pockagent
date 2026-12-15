import { Children, type ReactNode, useEffect, useId, useState } from 'react'
import { SETTINGS_PAGES } from '@shared/settings-pages'
import { Button } from '@/components/ui/button'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'

/** The pieces Settings is built from, shared by its sections in other files. */

/**
 * A section of Settings, shown only on its page (12.20). `about` says what it's for and `action`
 * adds to it (Add server), in its heading rather than a first row that repeats its title.
 */
export function Section({
  title,
  about,
  action,
  children,
}: {
  title: string
  about?: string
  action?: ReactNode
  children?: ReactNode
}) {
  const page = useStore((s) => SETTINGS_PAGES.find((p) => p.id === s.settingsPage))
  if (!page || !(page.sections as readonly string[]).includes(title)) return null
  const rows = Children.toArray(children)
  return (
    // The aria-label names it when its heading is the page's own (its first section, or its only one).
    <section data-section={title} aria-label={title} className="flex flex-col gap-2">
      {(title !== page.title || about || action) && (
        <div className="flex items-end justify-between gap-4">
          <div className="min-w-0">
            {title !== page.title && (
              <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{title}</h2>
            )}
            {about && <p className="text-xs text-muted-foreground">{about}</p>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      {rows.length > 0 && <div className="flex flex-col divide-y rounded-xl border bg-card">{rows}</div>}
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
  title,
  below = false,
  children,
}: {
  label: string
  hint?: string
  /** Before the label, like a provider's logo (12.8). */
  icon?: ReactNode
  /** Its tooltip: a tool's own name, say (12.20). */
  title?: string
  below?: boolean
  children?: ReactNode
}) {
  const id = useId()
  return (
    // ⌘K finds a row by its label to show it (8.15f, shared/setting-entries.ts). A group named by
    // its label, so VoiceOver says which setting a switch or menu is for (12.4).
    <div
      data-setting={label}
      title={title}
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
