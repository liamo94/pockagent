import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * A choice of a few options side by side, such as Appearance's System, Light and Dark (12.4). A
 * radio group to VoiceOver, moved through with the arrow keys, as tall as the controls beside it.
 */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  wide = false,
  compact = false,
}: {
  label: string
  options: readonly { value: T; label: string; icon?: ReactNode }[]
  value: T
  onChange: (value: T) => void
  /** Stretch to the row's width, each option taking an equal share. */
  wide?: boolean
  /**
   * Too many to name them all (the add-key form's providers, 12.9): only the chosen one shows its
   * label, the rest their icon, with the label as their tooltip and their name for VoiceOver.
   */
  compact?: boolean
}) {
  const group = useRef<HTMLDivElement>(null)
  const step = (e: KeyboardEvent): void => {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!by) return
    e.preventDefault()
    const at = options.findIndex((o) => o.value === value)
    const next = Math.min(options.length - 1, Math.max(0, at + by))
    onChange(options[next]!.value)
    group.current?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus()
  }
  return (
    <div
      ref={group}
      role="radiogroup"
      aria-label={label}
      onKeyDown={step}
      className={cn('flex h-control-md gap-0.5 rounded-lg bg-muted p-0.5', wide ? 'w-full' : 'w-fit')}
    >
      {options.map((o) => {
        const chosen = o.value === value
        const iconOnly = compact && !chosen && !!o.icon
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={chosen}
            aria-label={iconOnly ? o.label : undefined}
            title={iconOnly ? o.label : undefined}
            tabIndex={chosen ? 0 : -1}
            onClick={() => onChange(o.value)}
            className={cn(
              'flex min-w-0 items-center justify-center gap-1.5 rounded-md px-2.5 text-xs whitespace-nowrap text-muted-foreground hover:text-foreground',
              wide && (iconOnly ? 'flex-none' : 'flex-1'),
              chosen && 'bg-card text-foreground shadow-sm',
            )}
          >
            {o.icon}
            {!iconOnly && <span className="truncate">{o.label}</span>}
          </button>
        )
      })}
    </div>
  )
}
