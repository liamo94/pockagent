import { useRef, type KeyboardEvent } from 'react'
import { THEMES, type ThemeId } from '@shared/themes'
import { useDarkMode } from '@/lib/dark-mode'
import { cn } from '@/lib/utils'

/**
 * Settings → Appearance → Theme: a card for each theme, drawn in its own colours, light or dark as
 * the window is. Each card sets `data-theme` itself, so the theme's variables apply inside it. A
 * radio group to VoiceOver, moved through with the arrow keys, as Segmented is.
 */
export function ThemePicker({ value, onChange }: { value: ThemeId; onChange: (theme: ThemeId) => void }) {
  const dark = useDarkMode()
  const group = useRef<HTMLDivElement>(null)
  const step = (e: KeyboardEvent): void => {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!by) return
    e.preventDefault()
    const at = THEMES.findIndex((t) => t.id === value)
    const next = Math.min(THEMES.length - 1, Math.max(0, at + by))
    onChange(THEMES[next]!.id)
    group.current?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus()
  }
  return (
    <div
      ref={group}
      role="radiogroup"
      aria-label="Theme"
      onKeyDown={step}
      className="grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-2"
    >
      {THEMES.map((t) => {
        const chosen = t.id === value
        return (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={chosen}
            aria-description={t.about}
            title={t.about}
            tabIndex={chosen ? 0 : -1}
            onClick={() => onChange(t.id)}
            data-theme={t.id}
            className={cn(
              dark && 'dark',
              'flex flex-col overflow-hidden rounded-lg border bg-card text-left text-card-foreground outline-offset-2',
              chosen ? 'border-transparent ring-2 ring-ring' : 'hover:border-input',
            )}
          >
            {/* A chat in small: your message, a reply, and the send button. */}
            <span aria-hidden className="flex h-12 flex-col justify-end gap-1 bg-background p-1.5">
              <span className="ml-auto h-2.5 w-2/5 rounded-full bg-user-bubble" />
              <span className="h-1.5 w-3/5 rounded-full bg-muted-foreground/40" />
              <span className="flex items-center gap-1">
                <span className="h-1.5 flex-1 rounded-full bg-muted" />
                <span className="size-3 rounded-full bg-brand" />
              </span>
            </span>
            <span className="truncate border-t px-2 py-1 text-xs">{t.name}</span>
          </button>
        )
      })}
    </div>
  )
}
