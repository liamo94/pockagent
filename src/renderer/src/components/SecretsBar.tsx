import { KeyRoundIcon } from 'lucide-react'
import { describeSecrets, type SecretsIn } from '@shared/secrets'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/**
 * What the first ↩ found before sending (7.1): which secrets, and where. ↩ again (or Mask and send)
 * masks them, Send anyway sends them as they are, and Edit goes back to the text. Without
 * `onMask`, they're masked when you pick what to do (⌃⌥A's actions), and the bar only says so.
 */
export function SecretsBar({
  found,
  onMask,
  onSendAnyway,
  onEdit,
  sendingAnyway,
  className,
}: {
  found: SecretsIn[]
  onMask?: () => void
  onSendAnyway: () => void
  onEdit?: () => void
  /** ⌃⌥A's bar, after Send anyway: they'll go as they are, with a way to mask them again. */
  sendingAnyway?: boolean
  className?: string
}) {
  const what = describeSecrets(found)
  const several = found.reduce((n, f) => n + f.secrets.length, 0) > 1
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-1.5 text-xs text-amber-800 dark:text-amber-300',
        className,
      )}
    >
      <KeyRoundIcon className="size-3.5 shrink-0" />
      <span className="min-w-48 flex-1">
        {sendingAnyway
          ? `Found ${what}. ${several ? 'They go as they are' : 'It goes as it is'}.`
          : onMask
            ? `Found ${what}. Mask before sending?`
            : `Found ${what}. ${several ? 'They go masked, and pasting the reply back puts them back' : 'It goes masked, and pasting the reply back puts it back'}.`}
      </span>
      <div className="ml-auto flex items-center gap-1.5">
        {onEdit && (
          <Button size="xs" variant="ghost" onClick={onEdit}>
            Edit
          </Button>
        )}
        <Button size="xs" variant="ghost" onClick={onSendAnyway}>
          {sendingAnyway ? 'Mask it' : 'Send anyway'}
        </Button>
        {onMask && (
          <Button size="xs" onClick={onMask}>
            Mask and send <kbd className="font-sans opacity-70">↩</kbd>
          </Button>
        )}
      </div>
    </div>
  )
}
