import { Children, type ReactNode, useEffect, useId, useState } from 'react'
import { SETTINGS_PAGES } from '@shared/settings-pages'
import { Button } from '@/components/ui/button'
import { RowLabel } from '@/lib/row-label'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'

/** The pieces Settings is built from, shared by its sections in other files. */

/**
 * A section of Settings, shown only on its page (12.20). `about` says what it's for and `action`
 * adds to it (Add server), in its heading rather than a first row that repeats its title.
 */
export function Section({
  title,
  heading,
  about,
  action,
  children,
}: {
  title: string
  /** A heading other than its title (12.29): Providers' first section says "Connected". */
  heading?: string
  about?: string
  action?: ReactNode
  children?: ReactNode
}) {
  const page = useStore((s) => SETTINGS_PAGES.find((p) => p.id === s.settingsPage))
  if (!page || !(page.sections as readonly string[]).includes(title)) return null
  const rows = Children.toArray(children)
  // Nothing in it, and nothing to say or do: Connected with nothing connected, say.
  if (rows.length === 0 && !about && !action) return null
  // Its title is the page's own, said once at the top, unless it has a heading of its own.
  const shownHeading = heading ?? (title !== page.title ? title : null)
  return (
    // The aria-label names it when its heading is the page's own (its first section, or its only one).
    <section data-section={title} aria-label={title} className="flex flex-col gap-2">
      {(shownHeading || about || action) && (
        <div className="flex items-end justify-between gap-4">
          <div className="min-w-0">
            {shownHeading && (
              <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{shownHeading}</h2>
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

/** A connected provider's mark beside its name (12.29): a green dot and the word, not only colour. */
export function ConnectedBadge() {
  return (
    <span className="ml-2 inline-flex items-center gap-1 align-[1px] text-2xs font-medium text-emerald-700 dark:text-emerald-400">
      <span aria-hidden className="size-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400" />
      Connected
    </span>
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
  badge,
  below = false,
  children,
}: {
  label: string
  /** After the label, like a provider's Connected (12.29). */
  badge?: ReactNode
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
          <div id={`${id}-label`}>
            {label}
            {badge}
          </div>
          {hint && (
            <div id={`${id}-hint`} className="text-xs text-muted-foreground">
              {hint}
            </div>
          )}
        </div>
      </div>
      {/* Menus and fields at one width (12.29), so a page's controls line up as a column; a longer
          value still grows. */}
      <div className="shrink-0 [&>[aria-haspopup=menu]]:min-w-40 [&>[aria-haspopup=menu]]:justify-between [&>input]:w-40">
        <RowLabel.Provider value={`${id}-label`}>{children}</RowLabel.Provider>
      </div>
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
