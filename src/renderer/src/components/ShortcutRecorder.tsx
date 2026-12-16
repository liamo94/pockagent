import { useState } from 'react'
import { toAccelerator, typesText } from '@shared/shortcuts'
import { formatShortcut } from '@/lib/format'
import { cn } from '@/lib/utils'

/**
 * Click, then press the new shortcut. Esc cancels; Backspace clears. `to` shows a range, like ⌘1–⌘9.
 * `inWindow` is for a shortcut inside the window, which can't be keys that type, like ⇧A.
 */
export function ShortcutRecorder({
  value,
  to,
  inWindow = false,
  onChange,
}: {
  value: string
  to?: string
  inWindow?: boolean
  onChange: (accelerator: string) => void
}) {
  const [recording, setRecording] = useState(false)

  return (
    <button
      type="button"
      onClick={() => setRecording(true)}
      onBlur={() => setRecording(false)}
      onKeyDown={(e) => {
        if (!recording) return
        e.preventDefault()
        e.stopPropagation()
        if (e.key === 'Escape') return setRecording(false)
        if (e.key === 'Backspace' && !e.metaKey && !e.ctrlKey && !e.altKey) {
          onChange('')
          return setRecording(false)
        }
        const accelerator = toAccelerator(e)
        if (accelerator && !(inWindow && typesText(accelerator))) {
          onChange(accelerator)
          setRecording(false)
        }
      }}
      // None set is an empty slot, dashed with a quiet "Set…", so set keys stand out (12.20). Its edge
      // is a control's, 3:1 against the page (12.29), as the fields' are.
      aria-label={recording || value ? undefined : 'No shortcut. Set one'}
      className={cn(
        'min-w-28 rounded-md border border-input bg-card px-2.5 py-1 text-center text-xs tracking-wide',
        !value && !recording && 'border-dashed bg-transparent text-muted-foreground',
        recording && 'border-brand text-brand',
      )}
    >
      {recording ? 'Press keys…' : value ? `${formatShortcut(value)}${to ? `–${formatShortcut(to)}` : ''}` : 'Set…'}
    </button>
  )
}
