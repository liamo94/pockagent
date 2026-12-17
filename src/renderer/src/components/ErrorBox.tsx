import { TriangleAlertIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * The one error box (12.5): what failed, in the app's card with a red icon, with what you can do
 * about it on the right. For something that failed, like a reply or a server; a form's mistake is
 * a FieldError.
 * `live` reads it out as it appears, for an error you just caused rather than one in the history.
 */
export function ErrorBox({
  children,
  actions,
  live,
  className,
}: {
  children: ReactNode
  actions?: ReactNode
  live?: boolean
  className?: string
}) {
  return (
    <div
      role={live ? 'alert' : undefined}
      className={cn(
        // A card in the app's own colours, red only in its icon (Phase 12's closing review: red
        // text, edge, fill and buttons at once read as alarm, not as what to do next).
        'flex items-start gap-2 rounded-lg border bg-card px-3 py-2 text-foreground',
        className,
      )}
    >
      <TriangleAlertIcon className="mt-[0.2em] size-[1.15em] shrink-0 text-destructive" />
      <div className="selectable min-w-0 flex-1 break-words">{children}</div>
      {actions && <div className="flex shrink-0 items-start gap-1">{actions}</div>}
    </div>
  )
}

/** What's wrong with what you typed or chose, in red under the form, read out as it appears. */
export function FieldError({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p role="alert" className={cn('flex items-start gap-1.5 text-xs text-destructive', className)}>
      <TriangleAlertIcon className="mt-px size-3.5 shrink-0" />
      <span className="selectable min-w-0 flex-1 whitespace-pre-wrap">{children}</span>
    </p>
  )
}
