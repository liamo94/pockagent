import { tagColor } from '@shared/tags'
import { cn } from '@/lib/utils'

/** A tag in its colour (Liam's list): a dot and its name, in a pill, in the sidebar and ⌘K's chat lists. */
export function TagPill({ tag, className }: { tag: string; className?: string }) {
  return (
    <span className={cn('flex items-center gap-1 rounded-full bg-foreground/6 py-px pr-1.5 pl-1', className)}>
      <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ background: `var(--tag-${tagColor(tag)})` }} />
      <span className="truncate">
        <span className="sr-only">#</span>
        {tag}
      </span>
    </span>
  )
}
