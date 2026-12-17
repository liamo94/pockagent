import { CheckIcon } from 'lucide-react'
import { currentChat, currentModel, currentModelInfo, currentProvider } from '@shared/command-context'
import { fuzzySort } from '@shared/fuzzy'
import {
  chatHas,
  groupBlocked,
  modelHas,
  modelKey,
  providerHas,
  TOOL_GROUPS,
  type ToolGroup,
} from '@shared/model-tools'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { api, reportErrors } from '@/lib/api'
import { useStore } from '@/lib/store'
import type { PageProps } from './pages'

/**
 * A group's row: its name, what it is, and a tick when it's on. Selecting it turns it on or off and
 * keeps the page open, so several can be changed in a row (12.22). One the model can't have is
 * dimmed, saying why.
 */
function GroupItem({
  group,
  on,
  why,
  from,
  onToggle,
}: {
  group: (typeof TOOL_GROUPS)[number]
  on: boolean
  why: string | null
  /** Where its state comes from: "as the model's", or "in this chat only" for this page's own choice. */
  from: string
  onToggle: () => void
}) {
  return (
    <CommandItem value={`tool-group:${group.id}`} disabled={!!why} onSelect={onToggle}>
      <span className="flex min-w-0 flex-1 flex-col">
        <span>{group.name}</span>
        <span className="truncate text-2xs text-muted-foreground">
          {why ?? `${group.about} · ${on ? 'on' : 'off'} ${from}`}
        </span>
      </span>
      {on && !why && <CheckIcon className="text-foreground" />}
    </CommandItem>
  )
}

/**
 * Tools in this chat (12.22): turns a group on or off for the chat on screen alone, over its
 * model's. Back to what the model has, it follows the model again. Search is the Web toggle's.
 */
export function ChatToolsPage({ query }: PageProps) {
  const state = useStore()
  const chat = currentChat(state)
  const model = currentModel(state)
  const provider = currentProvider(state)
  const settings = state.settings
  if (!model || !provider || !settings) return null
  const own = chat
    ? { tools: chat.tools, webSearch: chat.webSearch }
    : { tools: state.draftTools, webSearch: state.draftWebSearch }
  const info = currentModelInfo(state)
  return (
    <CommandGroup heading={`Tools in this chat · ${info?.name ?? model.modelId}`}>
      {fuzzySort(TOOL_GROUPS, query, (g) => `${g.name} ${g.about}`).map((group) => {
        const on = chatHas(group.id, model, settings, own)
        const modelOn = modelHas(group.id, model, settings)
        const said = group.id === 'search' ? own.webSearch : own.tools[group.id]
        return (
          <GroupItem
            key={group.id}
            group={group}
            on={on}
            why={groupBlocked(group.id, provider, info ?? undefined)}
            from={said === undefined || said === null ? 'as the model’s' : 'in this chat only'}
            // The same as the model's, it stops being this chat's own, so it follows the model again.
            onToggle={() => reportErrors(state.setTool(group.id, !on === modelOn ? null : !on))}
          />
        )
      })}
    </CommandGroup>
  )
}

/**
 * Tools for this model (12.22): what the chat's model gets in every chat, as Settings → Tools →
 * Models sets it. The same as its provider's, it follows the provider again.
 */
export function ModelToolsPage({ query }: PageProps) {
  const state = useStore()
  const model = currentModel(state)
  const provider = currentProvider(state)
  const settings = state.settings
  if (!model || !provider || !settings) return null
  const info = currentModelInfo(state)
  const key = modelKey(model)
  const toggle = (group: ToolGroup, on: boolean): void => {
    const rest = Object.fromEntries(Object.entries(settings.modelTools[key] ?? {}).filter(([g]) => g !== group))
    const choices = on === providerHas(group, model.providerId, settings) ? rest : { ...rest, [group]: on }
    const modelTools = { ...settings.modelTools, [key]: choices }
    if (Object.keys(choices).length === 0) delete modelTools[key]
    reportErrors(api.settings.update({ modelTools }))
  }
  return (
    <CommandGroup heading={`Tools for ${info?.name ?? model.modelId}, in every chat`}>
      {fuzzySort(TOOL_GROUPS, query, (g) => `${g.name} ${g.about}`).map((group) => {
        const on = modelHas(group.id, model, settings)
        return (
          <GroupItem
            key={group.id}
            group={group}
            on={on}
            why={groupBlocked(group.id, provider, info ?? undefined)}
            from={settings.modelTools[key]?.[group.id] === undefined ? `as ${provider.name}’s` : 'for this model'}
            onToggle={() => toggle(group.id, !on)}
          />
        )
      })}
    </CommandGroup>
  )
}
