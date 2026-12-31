import { useEffect } from 'react'
import { SquareIcon, Volume2Icon } from 'lucide-react'
import { stopSpeaking } from '@/lib/speech'
import { useStore } from '@/lib/store'

/** Whatever has Esc first while it's open: ⌘K, a dialog, a menu. */
export const TAKES_ESC = '[role="dialog"], [role="menu"], [role="listbox"], [cmdk-root]'

/**
 * While a reply is read aloud (12.25), Esc stops it, from anywhere in the window, unless something
 * open has Esc first. Mounted once, in App.
 */
export function EscStopsReading() {
  const reading = useStore((s) => s.speakingId !== null)
  useEffect(() => {
    if (!reading) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector(TAKES_ESC)) return
      e.preventDefault()
      e.stopPropagation()
      stopSpeaking()
    }
    // First, before the composer's own Esc.
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [reading])
  return null
}

/**
 * "Reading aloud · Stop" over the composer while a reply is read (12.25), so Stop is there however
 * far the reply has scrolled away. At the column's right, clear of the jump-to-latest button.
 */
export function ReadingPill() {
  const reading = useStore((s) => s.speakingId !== null)
  if (!reading) return null
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-full z-10 mb-2 px-4">
      <div className="mx-auto flex max-w-reading justify-end">
        <button
          type="button"
          onClick={stopSpeaking}
          title="Stop reading (esc)"
          className="pointer-events-auto flex h-control-sm items-center gap-1.5 rounded-full border bg-popover pr-1 pl-2.5 text-xs shadow-md"
        >
          <Volume2Icon aria-hidden className="size-3.5 text-muted-foreground motion-safe:animate-pulse" />
          Reading aloud
          <span className="flex h-6 items-center gap-1 rounded-full bg-muted px-2 font-medium hover:bg-pressed">
            <SquareIcon aria-hidden className="size-2.5 fill-current" />
            Stop
          </span>
        </button>
      </div>
    </div>
  )
}
