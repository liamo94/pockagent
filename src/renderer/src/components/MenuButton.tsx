import { ChevronDownIcon } from 'lucide-react'
import type { ComponentProps } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/**
 * A value that opens a menu, such as Settings' "1 hour ⌄": a bordered button with the composer
 * pickers' chevron, so it doesn't read as an action (12.4). Goes inside a DropdownMenuTrigger.
 */
export function MenuButton({ className, children, ...props }: ComponentProps<typeof Button>) {
  return (
    <Button size="md" variant="outline" className={cn('max-w-56 gap-1 pr-2', className)} {...props}>
      <span className="truncate">{children}</span>
      <ChevronDownIcon className="size-3.5 text-muted-foreground" />
    </Button>
  )
}
