import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { Accent } from '@shared/accent'
import { THEMES, type ThemeId } from '@shared/themes'
import { useDarkMode } from '@/lib/dark-mode'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { Segmented } from './Segmented'
import { Row } from './SettingsParts'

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

const ACCENT_HINTS = {
  theme: "The theme's own colour",
  mac: "Your Mac's, from System Settings → Appearance",
  custom: 'Any colour; buttons and text on it are kept readable',
}

/**
 * Settings → Appearance → Accent colour (shared/accent.ts): the theme's own, the Mac's, or any
 * colour from the Mac's colour picker. Dragging in the picker shows each colour at once and saves
 * once it settles.
 */
export function AccentRow({
  theme,
  value,
  onChange,
}: {
  theme: ThemeId
  value: Accent
  onChange: (accent: Accent) => void
}) {
  const macAccent = useStore((s) => s.macAccent)
  const themeColour = THEMES.find((t) => t.id === theme)!.colour
  const kind = value === 'theme' || value === 'mac' ? value : 'custom'
  const [picking, setPicking] = useState<Accent | null>(null)
  const saving = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(saving.current), [])
  const custom = kind === 'custom' ? (picking ?? value) : themeColour
  const pick = (colour: string): void => {
    setPicking(colour as Accent)
    clearTimeout(saving.current)
    saving.current = setTimeout(() => {
      onChange(colour as Accent)
      setPicking(null)
    }, 150)
  }
  const dot = (colour: string | null) => (
    <span aria-hidden className="size-2.5 rounded-full" style={{ backgroundColor: colour ?? 'transparent' }} />
  )
  return (
    <Row label="Accent colour" hint={ACCENT_HINTS[kind]}>
      <div className="flex items-center gap-2">
        <Segmented<'theme' | 'mac' | 'custom'>
          label="Accent colour"
          options={[
            { value: 'theme', label: 'Theme', icon: dot(themeColour) },
            { value: 'mac', label: 'Mac', icon: dot(macAccent) },
            { value: 'custom', label: 'Custom', icon: dot(custom) },
          ]}
          value={kind}
          onChange={(next) => onChange(next === 'custom' ? (custom as Accent) : next)}
        />
        {kind === 'custom' && (
          <input
            type="color"
            aria-label="Pick a colour"
            value={custom}
            onChange={(e) => pick(e.target.value)}
            className="size-control-md cursor-pointer rounded-md border border-input bg-transparent p-1 [&::-webkit-color-swatch]:rounded-sm [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0"
          />
        )}
      </div>
    </Row>
  )
}
