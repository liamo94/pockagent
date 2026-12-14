import type { ComponentProps } from 'react'
import type { InlineEditState } from '@/hooks/useInlineEdit'
import { cn } from '@/lib/utils'

/** A one-line box for renaming in place. Saves on Enter, or when you click away. */
export function InlineEdit({ edit, className, ...props }: { edit: InlineEditState } & ComponentProps<'input'>) {
  return (
    <input
      value={edit.draft ?? ''}
      onChange={(e) => edit.setDraft(e.target.value)}
      onBlur={edit.save}
      onKeyDown={edit.onKeyDown}
      className={cn('rounded-sm border bg-card outline-none', className)}
      {...props}
    />
  )
}
