import { useState } from 'react'
import { toAccelerator } from '@shared/shortcuts'
import { formatShortcut } from '@/lib/format'
import { cn } from '@/lib/utils'

/** Click, then press the new shortcut. Esc cancels; Backspace clears. `to` shows a range, like ⌘1–⌘9. */
export function ShortcutRecorder({
  value,
  to,
  onChange,
}: {
  value: string
  to?: string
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
        if (accelerator) {
          onChange(accelerator)
          setRecording(false)
        }
      }}
      className={cn(
        'min-w-28 rounded-md border bg-card px-2.5 py-1 text-center font-mono text-xs',
        recording && 'border-teal text-teal',
      )}
    >
      {recording ? 'Press keys…' : value ? `${formatShortcut(value)}${to ? `–${formatShortcut(to)}` : ''}` : 'None'}
    </button>
  )
}
