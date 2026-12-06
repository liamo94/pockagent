import { FileTextIcon, XIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * A file waiting to be sent: an image's thumbnail or a file's name, with × to remove it. The ×
 * shows on hover and when it has the keyboard, and stays in the tab order, so Tab reaches it.
 */
export function AttachmentChip({
  name,
  imageUrl,
  onRemove,
  size = 'md',
}: {
  name: string
  /** Shown as a thumbnail when it's an image. */
  imageUrl?: string
  onRemove: () => void
  size?: 'sm' | 'md'
}) {
  const box = size === 'sm' ? 'size-12' : 'size-14'
  return (
    <div className="group relative">
      {imageUrl ? (
        <img src={imageUrl} alt={name} className={cn(box, 'rounded-lg border object-cover')} />
      ) : (
        <div
          className={cn(
            size === 'sm' ? 'h-12' : 'h-14',
            'flex max-w-40 items-center gap-1.5 rounded-lg border bg-muted px-2 text-xs',
          )}
        >
          <FileTextIcon className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate">{name}</span>
        </div>
      )}
      <button
        type="button"
        aria-label={`Remove ${name}`}
        onClick={onRemove}
        className="absolute -top-1.5 -right-1.5 rounded-full border bg-popover p-0.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
      >
        <XIcon className="size-3" />
      </button>
    </div>
  )
}
