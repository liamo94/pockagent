import { CpuIcon } from 'lucide-react'
import { fuzzySort } from '@shared/fuzzy'
import { paletteCommands } from '@shared/commands'
import { pickKey } from '@shared/frecency'
import { CommandGroup, CommandItem, CommandShortcut } from '@/components/ui/command'
import { runCommand, useCommandContext } from '@/lib/commands'
import { formatShortcut, sameModel } from '@/lib/format'
import { useCurrentModel, useStore } from '@/lib/store'
import { ModelRow, useModelFit } from '../ModelPicker'
import { PromptList } from './chat-pages'
import { ChatList } from './chats'
import { commandIcon } from './icons'
import type { PageProps } from './pages'
import { usePickRank } from './picks'

/** How many models the top level shows. */
const TOP_LEVEL_MODELS = 5

/** ⌘K before you open one of its lists: commands, then models, saved prompts and chats as you type. */
export function TopLevel(props: PageProps) {
  const { query } = props
  const typed = query.trim().length >= 2
  return (
    <>
      <Commands {...props} />
      {typed && <Models {...props} />}
      {typed && <PromptList {...props} limit={3} />}
      <ChatList {...props} />
    </>
  )
}

function Commands({ query, close }: PageProps) {
  const ctx = useCommandContext()
  const rank = usePickRank()
  const addPick = useStore((s) => s.addPick)
  const shortcuts = useStore((s) => s.settings?.windowShortcuts)
  const commands = paletteCommands(ctx, query, rank)
  if (commands.length === 0) return null
  return (
    <CommandGroup heading="Commands">
      {commands.map((c) =>
        c.reason ? (
          // Searched for, but it doesn't apply now: say why rather than leave it out.
          <CommandItem key={c.id} value={`command:${c.id}`} disabled>
            {commandIcon(c.id, ctx)}
            <span className="min-w-0 flex-1 truncate">
              {c.label} <span className="text-xs">· {c.reason}</span>
            </span>
          </CommandItem>
        ) : (
          // Commands that open one of ⌘K's lists reopen it straight away.
          <CommandItem
            key={c.id}
            value={`command:${c.id}`}
            onSelect={() =>
              close(() => {
                addPick(pickKey.command(c.id))
                runCommand(c.id)
              })
            }
          >
            {commandIcon(c.id, ctx)}
            {c.label}
            {shortcuts?.[c.id] && <CommandShortcut>{formatShortcut(shortcuts[c.id]!)}</CommandShortcut>}
          </CommandItem>
        ),
      )}
    </CommandGroup>
  )
}

/** Models from every connected provider, once you've typed enough to narrow them down. */
function Models({ query, close }: PageProps) {
  const providers = useStore((s) => s.providers)
  const setModel = useStore((s) => s.setModel)
  const rank = usePickRank()
  const addPick = useStore((s) => s.addPick)
  const currentModel = useCurrentModel()
  const fit = useModelFit()
  const connected = providers.filter((p) => p.connected)
  const shown = fuzzySort(
    connected.flatMap((p) => p.models.map((model) => ({ model, provider: p }))),
    query,
    ({ model }) => `${model.name} ${model.modelId}`,
    ({ model }) => rank(pickKey.model(model)),
  ).slice(0, TOP_LEVEL_MODELS)
  if (shown.length === 0) return null
  return (
    <CommandGroup heading="Models">
      {shown.map(({ model, provider }) => (
        <CommandItem
          key={`${provider.id}:${model.modelId}`}
          value={`model:${provider.id}:${model.modelId}`}
          onSelect={() =>
            close(() => {
              addPick(pickKey.model(model))
              void setModel(model)
            })
          }
        >
          <CpuIcon />
          <ModelRow model={model} selected={sameModel(model, currentModel)} note={fit(model)} />
          {connected.length > 1 && <span className="shrink-0 text-xs text-muted-foreground">{provider.name}</span>}
        </CommandItem>
      ))}
    </CommandGroup>
  )
}
