import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { PlusIcon } from 'lucide-react'
import type { Accent } from '@shared/accent'
import {
  LOOK_VARIABLES,
  TINTS,
  lookOf,
  lookVariables,
  freeThemeName,
  themeColour,
  type CustomTheme,
  type Look,
} from '@shared/custom-themes'
import type { Settings } from '@shared/settings'
import { THEMES, type ThemeId } from '@shared/themes'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useDarkMode } from '@/lib/dark-mode'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { MenuButton } from './MenuButton'
import { Segmented } from './Segmented'
import { Row } from './SettingsParts'

type Update = (patch: Partial<Settings>) => void

/**
 * Settings → Appearance's Theme and the row under it: Accent colour for a built-in theme, or Edit
 * and Delete for one of yours, whose accent is its own. The editor opens from + and from a theme
 * of yours (its row, or right-click on its card).
 */
export function ThemeRows({ settings, update }: { settings: Settings; update: Update }) {
  const customs = settings.customThemes
  const own = customs.find((t) => t.id === settings.theme)
  const [editing, setEditing] = useState<{ theme: CustomTheme; adding: boolean } | null>(null)

  const add = (): void => {
    const look = lookOf(settings.theme, settings.accent, customs)
    const theme = { ...look, id: newId(), name: freeThemeName(customs) }
    setEditing({ theme, adding: true })
  }
  const save = (theme: CustomTheme): void => {
    const exists = customs.some((t) => t.id === theme.id)
    update({
      customThemes: exists ? customs.map((t) => (t.id === theme.id ? theme : t)) : [...customs, theme],
      theme: theme.id,
    })
    setEditing(null)
  }
  const duplicate = (theme: CustomTheme): void => {
    const copy = { ...theme, id: newId(), name: freeThemeName(customs, `${theme.name} copy`) }
    update({ customThemes: [...customs, copy], theme: copy.id })
  }
  // Yours goes, with Undo to bring it back; if it was the chosen one, the theme it started from
  // takes its place.
  const remove = (theme: CustomTheme): void => {
    const before = { customThemes: customs, theme: settings.theme }
    update({
      customThemes: customs.filter((t) => t.id !== theme.id),
      ...(settings.theme === theme.id && { theme: theme.base }),
    })
    setEditing(null)
    toast(`Deleted ${theme.name}`, { action: { label: 'Undo', onClick: () => update(before) } })
  }

  return (
    <>
      <Row
        label="Theme"
        hint={
          own
            ? `Yours, from ${THEMES.find((t) => t.id === own.base)!.name}`
            : THEMES.find((t) => t.id === settings.theme)?.about
        }
        below
      >
        <ThemePicker
          value={settings.theme}
          customs={customs}
          onChange={(theme) => update({ theme })}
          onAdd={add}
          menu={(theme) => [
            { label: 'Edit…', run: () => setEditing({ theme, adding: false }) },
            { label: 'Duplicate', run: () => duplicate(theme) },
            { label: 'Delete', run: () => remove(theme) },
          ]}
        />
      </Row>
      {own ? (
        <Row label="Your theme" hint="Its accent, background and links are its own">
          <div className="flex gap-2">
            <Button variant="outline" size="md" onClick={() => setEditing({ theme: own, adding: false })}>
              Edit…
            </Button>
            <Button variant="destructive-outline" size="md" onClick={() => remove(own)}>
              Delete
            </Button>
          </div>
        </Row>
      ) : (
        <AccentRow theme={settings.theme} value={settings.accent} onChange={(accent) => update({ accent })} />
      )}
      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        {/* The theme's background lets the window's blur through, so the dialog uses the popover's. */}
        <DialogContent className="max-h-[calc(100%-1rem)] gap-3 overflow-y-auto bg-popover p-4 sm:max-w-md">
          {editing && (
            <ThemeEditor
              key={editing.theme.id}
              start={editing.theme}
              adding={editing.adding}
              onSave={save}
              onDelete={() => remove(editing.theme)}
              onCancel={() => setEditing(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

const newId = (): string => `own-${crypto.randomUUID().slice(0, 8)}`

interface MenuItem {
  label: string
  run: () => void
}

/**
 * A card for each theme, drawn in its own colours, light or dark as the window is, then yours and
 * a + to make one. Each card sets `data-theme` itself, so the theme's variables apply inside it,
 * and yours lay their own over it. A radio group to VoiceOver, moved through with the arrow keys,
 * as Segmented is.
 */
function ThemePicker({
  value,
  customs,
  onChange,
  onAdd,
  menu,
}: {
  value: string
  customs: readonly CustomTheme[]
  onChange: (theme: string) => void
  onAdd: () => void
  menu: (theme: CustomTheme) => MenuItem[]
}) {
  const group = useRef<HTMLDivElement>(null)
  const ids = [...THEMES.map((t) => t.id as string), ...customs.map((t) => t.id)]
  const step = (e: KeyboardEvent): void => {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!by) return
    e.preventDefault()
    const next = Math.min(ids.length - 1, Math.max(0, ids.indexOf(value) + by))
    onChange(ids[next]!)
    group.current?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus()
  }
  const card = (id: string, name: string, about: string, look: Look | null): ReactNode => (
    <ThemeCard
      key={id}
      base={look?.base ?? (id as ThemeId)}
      look={look}
      name={name}
      about={about}
      chosen={id === value}
      onClick={() => onChange(id)}
    />
  )
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-2">
      <div ref={group} role="radiogroup" aria-label="Theme" onKeyDown={step} className="contents">
        {THEMES.map((t) => card(t.id, t.name, t.about, null))}
        {customs.map((t) => (
          <ContextMenu key={t.id}>
            <ContextMenuTrigger asChild>
              <div className="grid">{card(t.id, t.name, 'Yours; right-click to edit', t)}</div>
            </ContextMenuTrigger>
            <ContextMenuContent className="min-w-36">
              {menu(t).map((item) => (
                <ContextMenuItem key={item.label} onSelect={item.run}>
                  {item.label}
                </ContextMenuItem>
              ))}
            </ContextMenuContent>
          </ContextMenu>
        ))}
      </div>
      <button
        type="button"
        onClick={onAdd}
        title="Make your own theme"
        className="flex min-h-[4.6rem] flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-input text-xs text-muted-foreground outline-offset-2 hover:bg-muted hover:text-foreground"
      >
        <PlusIcon className="size-4" />
        New theme
      </button>
    </div>
  )
}

/** One theme as a chat in small: your message, a reply with a link in it, and the send button. */
function ThemeCard({
  base,
  look,
  name,
  about,
  chosen,
  onClick,
  large = false,
}: {
  base: ThemeId
  /** Yours, laid over `base`; null for a built-in theme as it is. */
  look: Look | null
  name: string
  about: string
  chosen?: boolean
  onClick?: () => void
  large?: boolean
}) {
  const dark = useDarkMode()
  const ref = useRef<HTMLElement>(null)
  useLook(ref, look, dark)
  const inside = (
    <>
      <span
        aria-hidden
        className={cn(
          'flex flex-col justify-end gap-1 bg-background p-1.5 [&>span]:shrink-0',
          large ? 'h-[4.5rem] gap-1.5 p-2.5' : 'h-12',
        )}
      >
        <span className={cn('ml-auto w-2/5 rounded-full bg-user-bubble', large ? 'h-3.5' : 'h-2.5')} />
        <span className="flex gap-1">
          <span className={cn('w-2/5 rounded-full bg-muted-foreground/40', large ? 'h-2' : 'h-1.5')} />
          <span className={cn('w-1/5 rounded-full bg-link', large ? 'h-2' : 'h-1.5')} />
        </span>
        <span className="flex items-center gap-1">
          <span className={cn('flex-1 rounded-full bg-muted', large ? 'h-2' : 'h-1.5')} />
          <span className={cn('rounded-full bg-brand', large ? 'size-5' : 'size-3')} />
        </span>
      </span>
      <span className="truncate border-t px-2 py-1 text-xs">{name}</span>
    </>
  )
  const className = cn(
    dark && 'dark',
    'flex flex-col overflow-hidden rounded-lg border bg-card text-left text-card-foreground outline-offset-2',
  )
  if (!onClick) {
    return (
      <span ref={ref} data-theme={base} className={className}>
        {inside}
      </span>
    )
  }
  return (
    <button
      ref={ref as RefObject<HTMLButtonElement>}
      type="button"
      role="radio"
      aria-checked={chosen}
      aria-description={about}
      title={about}
      tabIndex={chosen ? 0 : -1}
      onClick={onClick}
      data-theme={base}
      className={cn(className, chosen ? 'border-transparent ring-2 ring-ring' : 'hover:border-input')}
    >
      {inside}
    </button>
  )
}

/** A theme of yours laid over its base on one element, as App lays the chosen one over the page. */
function useLook(ref: RefObject<HTMLElement | null>, look: Look | null, dark: boolean): void {
  const macAccent = useStore((s) => s.macAccent)
  // Its fields, not the object: settings make a new one on every change.
  const { base, accent, tint, link } = look ?? {}
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !base || !accent || !tint || !link) return
    for (const name of LOOK_VARIABLES) el.style.removeProperty(name)
    const style = getComputedStyle(el)
    const vars = lookVariables({ base, accent, tint, link }, (name) => style.getPropertyValue(name), dark, macAccent)
    for (const [name, value] of Object.entries(vars)) el.style.setProperty(name, value)
  }, [ref, base, accent, tint, link, dark, macAccent])
}

/**
 * Making or changing a theme of yours: its name, the theme it starts from, and its accent,
 * background and links, with a card at the top drawn as it will look.
 */
function ThemeEditor({
  start,
  adding,
  onSave,
  onDelete,
  onCancel,
}: {
  start: CustomTheme
  adding: boolean
  onSave: (theme: CustomTheme) => void
  onDelete: () => void
  onCancel: () => void
}) {
  const [theme, setTheme] = useState(start)
  const set = (patch: Partial<CustomTheme>): void => setTheme((t) => ({ ...t, ...patch }))
  const macAccent = useStore((s) => s.macAccent)
  const nameId = useId()
  const name = theme.name.trim()
  const base = THEMES.find((t) => t.id === theme.base)!
  const submit = (): void => {
    if (name) onSave({ ...theme, name })
  }
  return (
    <>
      <DialogHeader className="text-left">
        <DialogTitle className="text-base">{adding ? 'New theme' : 'Edit theme'}</DialogTitle>
        <DialogDescription>
          Start from a theme and lay your own colours over it. Text on them is kept readable.
        </DialogDescription>
      </DialogHeader>
      <ThemeCard base={theme.base} look={theme} name={name || 'Untitled'} about="" large />
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <Field label="Name" htmlFor={nameId}>
          <Input
            id={nameId}
            autoFocus
            value={theme.name}
            maxLength={40}
            onChange={(e) => set({ name: e.target.value })}
          />
        </Field>
        <Field label="Starts from">
          {/* A menu, since four names side by side don't fit the small window. */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <MenuButton aria-label={`Starts from, ${base.name}`} className="self-start">
                <span className="flex items-center gap-1.5">
                  {dot(base.colour)}
                  {base.name}
                </span>
              </MenuButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuRadioGroup value={theme.base} onValueChange={(id) => set({ base: id as ThemeId })}>
                {THEMES.map((t) => (
                  <DropdownMenuRadioItem key={t.id} value={t.id}>
                    {dot(t.colour)}
                    {t.name}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </Field>
        <Field label="Accent">
          <ColourChoice
            label="Accent"
            options={[
              { value: 'theme', label: 'Theme', colour: base.colour },
              { value: 'mac', label: 'Mac', colour: macAccent },
            ]}
            fallback={themeColour(theme, macAccent)}
            value={theme.accent}
            onChange={(accent) => set({ accent: accent as Accent })}
          />
        </Field>
        <Field label="Background">
          <ColourChoice
            label="Background"
            options={[
              { value: 'none', label: 'None', colour: null },
              { value: TINTS.warm, label: 'Warm', colour: TINTS.warm },
              { value: TINTS.cool, label: 'Cool', colour: TINTS.cool },
            ]}
            fallback="#9b6bd6"
            value={theme.tint}
            onChange={(tint) => set({ tint })}
          />
        </Field>
        <Field label="Links">
          <ColourChoice
            label="Links"
            options={[{ value: 'theme', label: 'Theme', colour: null }]}
            fallback="#d9487a"
            value={theme.link}
            onChange={(link) => set({ link })}
          />
        </Field>
        <DialogFooter className="flex-row justify-end">
          {!adding && (
            <Button type="button" variant="destructive-outline" className="mr-auto" onClick={onDelete}>
              Delete
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" disabled={!name}>
            {adding ? 'Add' : 'Save'}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}

function Field({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div
      className="flex flex-col gap-1.5"
      role={htmlFor ? undefined : 'group'}
      aria-label={htmlFor ? undefined : label}
    >
      <label htmlFor={htmlFor} className="text-xs text-muted-foreground">
        {label}
      </label>
      {children}
    </div>
  )
}

const dot = (colour: string | null) => (
  <span
    aria-hidden
    className={cn('size-2.5 rounded-full', !colour && 'border border-input')}
    style={{ backgroundColor: colour ?? 'transparent' }}
  />
)

/**
 * A few named choices side by side, then Custom: any colour from the Mac's colour picker, which
 * shows beside it once it's chosen. `value` is one of `options`, or a colour of your own.
 */
function ColourChoice({
  label,
  options,
  fallback,
  value,
  onChange,
}: {
  label: string
  options: { value: string; label: string; colour: string | null }[]
  /** The colour Custom starts at. */
  fallback: string
  value: string
  onChange: (value: string) => void
}) {
  // Custom stays chosen while you pick, even through a colour that's one of the options.
  const [picking, setPicking] = useState(false)
  const custom = picking || !options.some((o) => o.value === value) ? value : null
  return (
    <div className="flex items-center gap-2">
      <Segmented<string>
        label={label}
        options={[
          ...options.map((o) => ({ value: o.value, label: o.label, icon: dot(o.colour) })),
          { value: 'custom', label: 'Custom', icon: dot(custom ?? fallback) },
        ]}
        value={custom ? 'custom' : value}
        onChange={(next) => {
          setPicking(next === 'custom')
          onChange(next === 'custom' ? fallback : next)
        }}
      />
      {custom && (
        <input
          type="color"
          aria-label={`${label}: pick a colour`}
          value={custom}
          onChange={(e) => onChange(e.target.value)}
          className="size-control-md cursor-pointer rounded-md border border-input bg-transparent p-1 [&::-webkit-color-swatch]:rounded-sm [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0"
        />
      )}
    </div>
  )
}

const ACCENT_HINTS = {
  theme: "The theme's own colour",
  mac: "Your Mac's, from System Settings → Appearance",
  custom: 'Any colour; buttons and text on it are kept readable',
}

/**
 * Settings → Appearance → Accent colour (shared/accent.ts), for a built-in theme: the theme's own,
 * the Mac's, or any colour from the Mac's colour picker. Dragging in the picker shows each colour
 * at once and saves once it settles.
 */
function AccentRow({ theme, value, onChange }: { theme: string; value: Accent; onChange: (accent: Accent) => void }) {
  const macAccent = useStore((s) => s.macAccent)
  const own = (THEMES.find((t) => t.id === theme) ?? THEMES[0]).colour
  const [picking, setPicking] = useState<Accent | null>(null)
  const saving = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(saving.current), [])
  const shown = picking ?? value
  const change = (next: string): void => {
    clearTimeout(saving.current)
    if (!next.startsWith('#')) {
      setPicking(null)
      onChange(next as Accent)
      return
    }
    setPicking(next as Accent)
    saving.current = setTimeout(() => {
      onChange(next as Accent)
      setPicking(null)
    }, 150)
  }
  return (
    <Row label="Accent colour" hint={ACCENT_HINTS[shown === 'theme' || shown === 'mac' ? shown : 'custom']}>
      <ColourChoice
        label="Accent colour"
        options={[
          { value: 'theme', label: 'Theme', colour: own },
          { value: 'mac', label: 'Mac', colour: macAccent },
        ]}
        fallback={own}
        value={shown}
        onChange={change}
      />
    </Row>
  )
}
