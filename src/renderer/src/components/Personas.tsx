import { useRef, useState } from 'react'
import { ChevronRightIcon, PlusIcon } from 'lucide-react'
import { personaSummary } from '@shared/personas'
import { THINKING_LEVELS, thinkingName } from '@shared/reasoning'
import type { Persona, PersonaPatch, ReasoningLevel } from '@shared/types'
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
import { useStore } from '@/lib/store'
import { PromptModel } from './SavedPrompts'
import { SaveSecretsBar } from './SecretsBar'
import { ConfirmButton, Row, Section } from './SettingsParts'

/**
 * Settings → Personas: a system prompt with the model and thinking level it suits. Picking one in
 * ⌘K copies them into the chat (shared/personas.ts).
 */
export function Personas() {
  const personas = useStore((s) => s.personas)
  const [open, setOpen] = useState<string | null>(null)
  const create = (): void => reportErrors(api.personas.create('New persona').then((persona) => setOpen(persona.id)))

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
        hint="A system prompt with the model and thinking level it suits. ⌘K → Persona picks one."
      >
        <Button size="sm" variant="outline" onClick={create}>
          <PlusIcon /> New persona
        </Button>
      </Row>
    </Section>
  )
}

function PersonaRow({ persona, onOpen }: { persona: Persona; onOpen: () => void }) {
  const models = useStore((s) => s.providers).flatMap((p) => p.models)
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex items-center gap-3 px-3.5 py-2.5 text-left first:rounded-t-xl hover:bg-accent/50"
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

      <div className="flex items-center justify-between">
        <ConfirmButton
          label="Delete"
          confirm="Delete persona?"
          onConfirm={() => reportErrors(api.personas.delete(persona.id))}
        />
        <Button size="sm" variant="outline" onClick={close}>
          Done
        </Button>
      </div>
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
        <Button size="sm" variant="outline">
          {value ? thinkingName(value) : none}
        </Button>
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
