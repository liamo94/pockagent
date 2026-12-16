import { useEffect, useRef, useState } from 'react'
import { ChevronRightIcon, PlusIcon, XIcon } from 'lucide-react'
import { personaSummary } from '@shared/personas'
import { THINKING_LEVELS, thinkingName } from '@shared/reasoning'
import type { AppRef, Persona, PersonaPatch, ReasoningLevel } from '@shared/types'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { api, reportErrors } from '@/lib/api'
import { useSecretsBeforeSave } from '@/lib/secrets'
import { reducedMotion } from '@/lib/motion'
import { useStore } from '@/lib/store'
import { PromptModel } from './SavedPrompts'
import { SaveSecretsBar } from './SecretsBar'
import { ConfirmButton, Row, Section } from './SettingsParts'
import { MenuButton } from './MenuButton'

/**
 * Settings → Personas: a system prompt with the model and thinking level it suits. Picking one in
 * ⌘K copies them into the chat (shared/personas.ts). One can be for apps: new chats started from
 * them use it (10.2).
 */
/** Who opens a new persona once it's made: the Personas section, while it's on screen. */
const opening = new Set<(id: string) => void>()

/**
 * Makes a persona and opens it in the Personas section, scrolled to: from there, or from Chat's
 * Persona row when there are none yet (12.29).
 */
export function newPersona(): void {
  reportErrors(api.personas.create('New persona').then((persona) => opening.forEach((open) => open(persona.id))))
}

export function Personas() {
  const personas = useStore((s) => s.personas)
  const [open, setOpen] = useState<string | null>(null)
  useEffect(() => {
    const show = (id: string): void => {
      setOpen(id)
      requestAnimationFrame(() =>
        document
          .querySelector('[data-section="Personas"]')
          ?.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' }),
      )
    }
    opening.add(show)
    return () => void opening.delete(show)
  }, [])

  return (
    <Section title="Personas">
      {personas.map((persona) =>
        open === persona.id ? (
          <PersonaEditor key={persona.id} persona={persona} close={() => setOpen(null)} />
        ) : (
          <PersonaRow key={persona.id} persona={persona} onOpen={() => setOpen(persona.id)} />
        ),
      )}
      <Row
        label={personas.length > 0 ? 'Add another' : 'No personas yet'}
        hint="A system prompt with its model and thinking. ⌘K → Persona picks one"
      >
        <Button size="md" variant="outline" onClick={newPersona}>
          <PlusIcon /> New persona
        </Button>
      </Row>
    </Section>
  )
}

function PersonaRow({ persona, onOpen }: { persona: Persona; onOpen: () => void }) {
  const models = useStore((s) => s.models)
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex items-center gap-3 px-3.5 py-2.5 text-left first:rounded-t-xl hover:bg-muted active:bg-pressed"
    >
      <div className="min-w-0 flex-1">
        <div className="truncate">{persona.name}</div>
        <div className="truncate text-xs text-muted-foreground">{personaSummary(persona, models)}</div>
      </div>
      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
    </button>
  )
}

/** One persona, open for editing. Each field saves when you leave it, as the rest of Settings does. */
function PersonaEditor({ persona, close }: { persona: Persona; close: () => void }) {
  const [name, setName] = useState(persona.name)
  const [systemPrompt, setSystemPrompt] = useState(persona.systemPrompt)
  const update = (patch: PersonaPatch): void => reportErrors(api.personas.update(persona.id, patch))
  const field = useRef<HTMLTextAreaElement>(null)
  const secrets = useSecretsBeforeSave('the persona’s system prompt', { field })

  return (
    <div className="flex flex-col gap-3 px-3.5 py-3">
      <Input
        autoFocus={persona.systemPrompt === ''}
        aria-label="Name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={() => name !== persona.name && update({ name })}
        className="font-medium"
      />
      <Textarea
        ref={field}
        aria-label="System prompt"
        value={systemPrompt}
        onChange={(e) => setSystemPrompt(e.target.value)}
        onBlur={() =>
          systemPrompt !== persona.systemPrompt &&
          secrets.attempt(systemPrompt, (saved) => {
            setSystemPrompt(saved)
            update({ systemPrompt: saved })
          })
        }
        placeholder="Who it is and how it answers. e.g. You are a careful editor. Keep the writer's voice; point out what's unclear."
        className="min-h-24 text-sm"
      />
      <SaveSecretsBar stop={secrets.stop} />
      <p className="-mt-1.5 text-xs text-muted-foreground">
        Becomes the chat’s own system prompt, in place of your custom instructions.
      </p>

      <div className="flex items-center justify-between gap-4">
        <div>
          <div>Model</div>
          <div className="text-xs text-muted-foreground">Switches the chat to it</div>
        </div>
        <PromptModel value={persona.model} onChange={(model) => update({ model })} />
      </div>

      <div className="flex items-center justify-between gap-4">
        <div>
          <div>Thinking</div>
          <div className="text-xs text-muted-foreground">For models that can think</div>
        </div>
        <ThinkingChoice value={persona.reasoning} onChange={(reasoning) => update({ reasoning })} />
      </div>

      <div className="flex items-start justify-between gap-4">
        <div>
          <div>Apps</div>
          <div className="text-xs text-muted-foreground">New chats started from them use it</div>
        </div>
        <AppsChoice persona={persona} onChange={(apps) => update({ apps })} />
      </div>

      <div className="flex items-center justify-between">
        <ConfirmButton
          label="Delete"
          confirm="Delete persona?"
          onConfirm={() => reportErrors(api.personas.delete(persona.id))}
        />
        <Button size="md" variant="outline" onClick={close}>
          Done
        </Button>
      </div>
    </div>
  )
}

/**
 * The apps a persona is for (10.2): each removable, and more added from the apps on this Mac. An app
 * that's another persona's says so; picking it moves it here.
 */
function AppsChoice({ persona, onChange }: { persona: Persona; onChange: (apps: AppRef[]) => void }) {
  const personas = useStore((s) => s.personas)
  const [installed, setInstalled] = useState<AppRef[] | null>(null)
  const owner = (bundleId: string): string | undefined =>
    personas.find((p) => p.id !== persona.id && p.apps.some((a) => a.bundleId === bundleId))?.name
  const mine = new Set(persona.apps.map((a) => a.bundleId))
  return (
    <div className="flex max-w-80 flex-wrap justify-end gap-1.5">
      {persona.apps.map((app) => (
        <span
          key={app.bundleId}
          className="flex items-center gap-1 rounded-full border bg-card py-0.5 pr-1 pl-2.5 text-xs"
        >
          {app.name}
          <button
            type="button"
            aria-label={`Stop using it for ${app.name}`}
            title={`Stop using it for ${app.name}`}
            className="rounded-full p-0.5 text-muted-foreground hover:bg-muted active:bg-pressed"
            onClick={() => onChange(persona.apps.filter((a) => a.bundleId !== app.bundleId))}
          >
            <XIcon className="size-3" />
          </button>
        </span>
      ))}
      <DropdownMenu
        onOpenChange={(open) => open && !installed && reportErrors(api.personas.installedApps().then(setInstalled))}
      >
        <DropdownMenuTrigger asChild>
          <Button size="md" variant="outline">
            <PlusIcon /> Add app
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-h-80 overflow-y-auto">
          {!installed && <DropdownMenuItem disabled>Looking…</DropdownMenuItem>}
          {installed
            ?.filter((app) => !mine.has(app.bundleId))
            .map((app) => (
              <DropdownMenuItem key={app.bundleId} onSelect={() => onChange([...persona.apps, app])}>
                {app.name}
                {owner(app.bundleId) && (
                  <span className="ml-auto pl-3 text-xs text-muted-foreground">{owner(app.bundleId)}</span>
                )}
              </DropdownMenuItem>
            ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

/** A thinking level, or null for the chat's own (`none` names that choice). */
export function ThinkingChoice({
  value,
  onChange,
  none = 'The chat’s level',
}: {
  value: ReasoningLevel | null
  onChange: (level: ReasoningLevel | null) => void
  none?: string
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <MenuButton>{value ? thinkingName(value) : none}</MenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => onChange(null)}>{none}</DropdownMenuItem>
        <DropdownMenuSeparator />
        {THINKING_LEVELS.map((level) => (
          <DropdownMenuItem key={level} onSelect={() => onChange(level)}>
            {thinkingName(level)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
