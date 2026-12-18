import { useEffect } from 'react'
import { addFileIconSprite, fileIcon } from '@/lib/file-icons'
import { cn } from '@/lib/utils'

/** A file's coloured icon from its name (lib/file-icons.ts), 16 pt unless `className` says. */
export function FileIcon({ path, className }: { path: string; className?: string }) {
  useEffect(addFileIconSprite, [])
  const icon = fileIcon(path)
  const style = { color: `var(--file-icon-${icon.hue})` }
  if ('Icon' in icon) return <icon.Icon aria-hidden className={cn('size-4 shrink-0', className)} style={style} />
  return (
    <svg aria-hidden viewBox="0 0 16 16" className={cn('size-4 shrink-0', className)} style={style}>
      <use href={`#${icon.symbol}`} />
    </svg>
  )
}
