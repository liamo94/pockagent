import { ChevronDownIcon } from 'lucide-react'
import { useId, type ComponentProps } from 'react'
import { Button } from '@/components/ui/button'
import { useRowLabelledBy } from '@/lib/row-label'
import { cn } from '@/lib/utils'

/**
 * A value that opens a menu, such as Settings' "1 hour ⌄": a bordered button with the composer
 * pickers' chevron, so it doesn't read as an action (12.4). Goes inside a DropdownMenuTrigger.
 */
export function MenuButton({ className, children, ...props }: ComponentProps<typeof Button>) {
  // In a Settings row, it's read as the row's label and its value: "Keep chats, Forever" (12.32).
  const value = useId()
  const labelledBy = useRowLabelledBy(value)
  return (
    <Button
      size="md"
      variant="outline"
      className={cn('max-w-56 gap-1 pr-2', className)}
      aria-labelledby={props['aria-label'] ? undefined : labelledBy}
      {...props}
    >
      <span id={value} className="truncate">
        {children}
      </span>
      <ChevronDownIcon className="size-3.5 text-muted-foreground" />
    </Button>
  )
}
