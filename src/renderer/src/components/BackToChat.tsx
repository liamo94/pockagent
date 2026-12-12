import { ArrowLeftIcon } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { runCommand } from '@/lib/commands'
import { formatShortcut } from '@/lib/format'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'

/** The way back from a view that covers the chat (Settings, Usage, the inspector), with its keys. */
export function BackToChat({ className }: { className?: string }) {
  const keys = useStore((s) => s.settings?.windowShortcuts['back-to-chat'])
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={() => runCommand('back-to-chat')}
          className={cn(
            'flex items-center gap-1 self-start text-xs text-muted-foreground hover:text-foreground',
            className,
          )}
        >
          <ArrowLeftIcon className="size-3.5" /> Back to chat
        </button>
      </TooltipTrigger>
      <TooltipContent>
        {keys ? `${formatShortcut(keys)} or ${formatShortcut('Escape')}` : formatShortcut('Escape')}
      </TooltipContent>
    </Tooltip>
  )
}
