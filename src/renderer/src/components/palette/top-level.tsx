import { CpuIcon } from 'lucide-react'
import { fuzzySort, matchesWords } from '@shared/fuzzy'
import { commandLabel, findCommand, paletteCommands, suggestedCommands, type PaletteCommandId } from '@shared/commands'
import { pickKey } from '@shared/frecency'
import { modelValue } from '@shared/palette-targets'
import { opensWithOpen } from '@shared/open-in'
import type { ModelInfo } from '@shared/types'
import { CommandGroup, CommandItem, CommandShortcut } from '@/components/ui/command'
import { runFromPalette, useCommandContext } from '@/lib/commands'
import { formatShortcut, sameModel } from '@/lib/format'
import { useCurrentModel, useStore } from '@/lib/store'
import { ModelRow, useModelFit } from '../ModelPicker'
import { ProviderLogo } from '../ProviderLogo'
import { PromptList } from './chat-pages'
import { ArgumentRow, AskRow } from './argument-pages'
import { SettingsResults } from './settings-page'
import { OpenInResults } from './open-in-page'
import { ChatList } from './chats'
import { commandIcon, commandTile } from './icons'
import type { PageProps } from './pages'
import { usePickRank } from './picks'
import { Matched } from './matched'

/** How many models the top level shows. */
const TOP_LEVEL_MODELS = 5

/** One kind of thing the top level can be narrowed to. */
export type Scope = 'commands' | 'chats' | 'prompts' | 'models' | 'settings'

/** Typed as the first character, each narrows the top level to one kind, shown as a chip. */
export const SCOPES: Record<string, { scope: Scope; name: string }> = {
  '>': { scope: 'commands', name: 'Commands' },
  '@': { scope: 'chats', name: 'Chats' },
  '/': { scope: 'prompts', name: 'Saved prompts' },
  '#': { scope: 'models', name: 'Models' },
  ',': { scope: 'settings', name: 'Settings' },
}

/**
 * ⌘K before you open one of its lists: suggestions and commands, then models, saved prompts and
 * chats as you type. Narrowed to a `scope`, it's only that kind, all of it.
 */
export function TopLevel({ scope, ...props }: PageProps & { scope: Scope | null }) {
  const typed = props.query.trim().length >= 2
  const opening = opensWithOpen(props.query)
  if (scope === 'commands') return <Commands {...props} />
  if (scope === 'chats') return <ChatList {...props} all />
  if (scope === 'prompts') return <PromptList {...props} />
  if (scope === 'models') return <Models {...props} all />
  if (scope === 'settings') return <SettingsResults {...props} all />
  return (
    <>
      <ArgumentRow {...props} />
      {/* Only once the search names an app ("open in vs", "zed"); first when it starts with "open". */}
      {typed && opening && <OpenInResults {...props} />}
      <Commands {...props} suggest />
      {typed && !opening && <OpenInResults {...props} />}
      {typed && <SettingsResults {...props} />}
      {typed && <Models {...props} />}
      {typed && <PromptList {...props} limit={3} />}
      <ChatList {...props} />
      <AskRow {...props} />
    </>
  )
}

/** The commands for the search, and before you type, up to three that fit the moment above them. */
function Commands({ query, close, suggest = false }: PageProps & { suggest?: boolean }) {
  const ctx = useCommandContext()
  const rank = usePickRank()
  const addPick = useStore((s) => s.addPick)
  const shortcuts = useStore((s) => s.settings?.windowShortcuts)
  const suggested = suggest && !query.trim() ? suggestedCommands(ctx) : []
  const commands = paletteCommands(ctx, query, rank).filter((c) => !suggested.includes(c.id))
  const row = (id: PaletteCommandId, label: string) => (
    <CommandItem
      key={id}
      value={`command:${id}`}
      style={commandTile(id)}
      onSelect={() =>
        close(() => {
          addPick(pickKey.command(id))
          runFromPalette(id)
        })
      }
    >
      {commandIcon(id, ctx)}
      <Label id={id} text={label} query={query} />
      {shortcuts?.[id] && <CommandShortcut>{formatShortcut(shortcuts[id]!)}</CommandShortcut>}
    </CommandItem>
  )
  return (
    <>
      {suggested.length > 0 && (
        <CommandGroup heading="Suggested">
          {suggested.map((id) => row(id, commandLabel(findCommand(id)!, ctx)))}
        </CommandGroup>
      )}
      {commands.length > 0 && (
        <CommandGroup heading="Commands">
          {commands.map((c) =>
            c.reason ? (
              // Searched for, but it doesn't apply now: say why rather than leave it out.
              <CommandItem key={c.id} value={`command:${c.id}`} style={commandTile(c.id)} disabled>
                {commandIcon(c.id, ctx)}
                <span className="min-w-0 flex-1 truncate">
                  <Matched text={c.label} query={query} /> <span className="text-xs">· {c.reason}</span>
                </span>
              </CommandItem>
            ) : (
              // Commands that open one of ⌘K's lists reopen it straight away.
              row(c.id, c.label)
            ),
          )}
        </CommandGroup>
      )}
    </>
  )
}

/**
 * The commands whose label is a setting and its value ("Appearance: Dark", "Folder: liamo.co"). Only
 * these split at the colon: others put a chat's title in their label ("Back to “Rust: …”"), and
 * "Previous model: Sonnet" names the model it switches to, not the one in use.
 */
const SHOWS_VALUE = new Set<PaletteCommandId>([
  'choose-provider',
  'choose-model',
  'choose-persona',
  'choose-thinking',
  'choose-window-opens',
  'choose-appearance',
  'choose-message-font',
  'choose-density',
  'choose-theme',
  'link-folder',
  'project-settings',
  'tag-chat',
])

/**
 * A command's name. One that names a setting's value shows the value on the right, muted, so the
 * names line up and the value reads as the state it's in.
 */
function Label({ id, text, query }: { id: PaletteCommandId; text: string; query: string }) {
  const at = SHOWS_VALUE.has(id) ? text.indexOf(': ') : -1
  if (at < 0)
    return (
      <span className="min-w-0 flex-1 truncate">
        <Matched text={text} query={query} />
      </span>
    )
  return (
    <>
      <span className="min-w-0 flex-1 truncate">
        <Matched text={text.slice(0, at)} query={query} />
        <span className="sr-only">: </span>
      </span>
      <span className="max-w-[45%] shrink-0 truncate text-muted-foreground">
        <Matched text={text.slice(at + 2)} query={query} />
      </span>
    </>
  )
}

/**
 * Models from every connected provider: the best five once you've typed enough to narrow them
 * down, or `all` of them, narrowed to models with #. Mixed in with chats and commands, a model
 * has to match on words, not letters picked out of its name and ID. One line each where the
 * preview beside the list shows its description.
 */
function Models({ query, close, all = false }: PageProps & { all?: boolean }) {
  const providers = useStore((s) => s.providers)
  const setModel = useStore((s) => s.setModel)
  const rank = usePickRank()
  const addPick = useStore((s) => s.addPick)
  const currentModel = useCurrentModel()
  const fit = useModelFit()
  const expanded = useStore((s) => s.expanded)
  const connected = providers.filter((p) => p.connected)
  const text = ({ model }: { model: ModelInfo }) => `${model.name} ${model.modelId}`
  const shown = fuzzySort(
    connected
      .flatMap((p) => p.models.map((model) => ({ model, provider: p })))
      .filter((m) => all || matchesWords(query, text(m))),
    query,
    text,
    ({ model }) => rank(pickKey.model(model)),
  ).slice(0, all ? undefined : TOP_LEVEL_MODELS)
  if (shown.length === 0) return null
  return (
    <CommandGroup heading="Models">
      {shown.map(({ model, provider }) => (
        <CommandItem
          key={`${provider.id}:${model.modelId}`}
          value={modelValue(model)}
          onSelect={() =>
            close(() => {
              addPick(pickKey.model(model))
              void setModel(model)
            })
          }
        >
          {provider.logo?.d || provider.logo?.brand ? (
            <ProviderLogo logo={provider.logo} className="size-4" />
          ) : (
            <CpuIcon />
          )}
          <ModelRow model={model} selected={sameModel(model, currentModel)} note={fit(model)} brief={expanded} />
          {connected.length > 1 && <span className="shrink-0 text-xs text-muted-foreground">{provider.name}</span>}
        </CommandItem>
      ))}
    </CommandGroup>
  )
}
