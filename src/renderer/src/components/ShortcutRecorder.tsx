import { useState, type KeyboardEvent } from 'react'
import { formatShortcut } from '@/lib/format'
import { cn } from '@/lib/utils'

const NAMED_KEYS: Record<string, string> = {
  Space: 'Space',
  Enter: 'Enter',
  Backspace: 'Backspace',
  Tab: 'Tab',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
}

/** Turns a key press into an Electron accelerator like "Control+Alt+Space", or null. */
export function toAccelerator(
  e: Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>,
): string | null {
  const key =
    NAMED_KEYS[e.code] ??
    (/^Key[A-Z]$/.test(e.code) ? e.code.slice(3) : null) ??
    (/^Digit\d$/.test(e.code) ? e.code.slice(5) : null) ??
    (/^F\d{1,2}$/.test(e.code) ? e.code : null)
  if (!key) return null
  const modifiers = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Command'].filter(
    Boolean,
  )
  // A global shortcut needs a modifier, apart from function keys.
  if (modifiers.length === 0 && !key.startsWith('F')) return null
  return [...modifiers, key].join('+')
}

/** Click, then press the new shortcut. Esc cancels; Backspace clears. */
export function ShortcutRecorder({ value, onChange }: { value: string; onChange: (accelerator: string) => void }) {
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
      {recording ? 'Press keys…' : value ? formatShortcut(value) : 'None'}
    </button>
  )
}
