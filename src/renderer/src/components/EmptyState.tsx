import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * The one empty state (12.5): what's missing, a hint at how to fill it, and a button that does
 * when there's one thing to do, like clearing a search that found nothing.
 */
export function EmptyState({
  icon: Icon,
  title,
  hint,
  action,
  className,
}: {
  icon?: LucideIcon
  title?: ReactNode
  hint?: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col items-center gap-1 px-4 py-6 text-center', className)}>
      {Icon && <Icon aria-hidden className="mb-1 size-5 text-muted-foreground" />}
      {title && <p className="text-sm font-medium break-words">{title}</p>}
      {hint && <p className="max-w-72 text-xs text-muted-foreground">{hint}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

/** A search's words as a title quotes them: “lisbon”, cut short when long. */
export function quoted(query: string): string {
  const q = query.trim()
  return `“${q.length > 40 ? `${q.slice(0, 39)}…` : q}”`
}
