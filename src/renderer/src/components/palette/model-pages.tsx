import { CheckIcon, XIcon } from 'lucide-react'
import { providerKind } from '@shared/accounts'
import { currentMessages } from '@shared/command-context'
import { pickKey } from '@shared/frecency'
import { fuzzyScore, fuzzySort } from '@shared/fuzzy'
import { rerunTarget } from '@shared/message-actions'
import { levelToSend, thinkingLevels, thinkingName } from '@shared/reasoning'
import type { ModelRef } from '@shared/types'
import { modelValue } from '@shared/palette-targets'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import { api } from '@/lib/api'
import { startReply } from '@/lib/past-limit'
import { cn } from '@/lib/utils'
import { billingNote, sameModel } from '@/lib/format'
import {
  useCurrentModel,
  useCurrentModelInfo,
  useCurrentPersona,
  useCurrentProvider,
  useCurrentReasoning,
  useStore,
} from '@/lib/store'
import { GroupHeading, IN_USE_ROW, ModelRow, PersonaRow, ThinkingRow, sharedInGroup, useModelFit } from '../ModelPicker'
import { ProviderLogo } from '../ProviderLogo'
import type { PageProps } from './pages'
import { usePickRank } from './picks'

/** Every model from the providers you've connected. */
const useConnectedModels = () => useStore((s) => s.providers).flatMap((p) => (p.connected ? p.models : []))

export function ProviderPage({ query, close }: PageProps) {
  const providers = useStore((s) => s.providers)
  const setProvider = useStore((s) => s.setProvider)
  const currentProvider = useCurrentProvider()
  return (
    <CommandGroup heading="Provider">
      {fuzzySort(
        providers.filter((p) => p.connected),
        query,
        (p) => `${p.name} ${p.formerly ?? ''}`,
      ).map((p) => (
        <CommandItem key={p.id} value={`provider:${p.id}`} onSelect={() => close(() => void setProvider(p.id))}>
          <ProviderLogo logo={p.logo} className="mt-0.5 size-4! self-start" />
          <div className="min-w-0 flex-1">
            <div>{p.name}</div>
            <div className="text-xs text-muted-foreground">{billingNote(p)}</div>
          </div>
          {p.id === currentProvider?.id && <CheckIcon className="text-foreground" />}
        </CommandItem>
      ))}
    </CommandGroup>
  )
}

export function ModelPage({ query, close }: PageProps) {
  const setModel = useStore((s) => s.setModel)
  const rank = usePickRank()
  const addPick = useStore((s) => s.addPick)
  const currentProvider = useCurrentProvider()
  const currentModel = useCurrentModel()
  const providers = useStore((s) => s.providers)
  const fit = useModelFit()
  const expanded = useStore((s) => s.expanded)
  // Every connected provider's (Liam: "a full list of models"), the chat's first. A chat on a key
  // you've removed (8.16a) has the other keys of the same provider first, with the same model at the top.
  const groups = currentProvider
    ? [currentProvider, ...providers.filter((p) => p.connected && p.id !== currentProvider.id && p.models.length > 0)]
    : providers
        .filter((p) => p.connected)
        .sort((a, b) => Number(sameKind(b, currentModel)) - Number(sameKind(a, currentModel)))
  const settings = useStore((s) => s.settings)
  const pick = (m: ModelRef): void =>
    close(() => {
      addPick(pickKey.model(m))
      void setModel(m)
    })
  return groups.map((p) => {
    // In the provider's order before you type, so the list doesn't move about; picks break ties after.
    const found = fuzzySort(
      currentProvider ? p.models : sameFirst(p.models, currentModel),
      query,
      (m) => `${m.name} ${m.modelId}`,
      query.trim() ? (m) => rank(pickKey.model(m)) : undefined,
    )
    // A provider with none matching leaves no heading behind: ⌘K doesn't filter rows itself.
    if (found.length === 0) return null
    const shared = sharedInGroup(p.models, p, settings)
    return (
      <CommandGroup key={p.id} heading={<GroupHeading provider={p} models={p.models} suffix=" models" />}>
        {found.map((m) => {
          const selected = sameModel(m, currentModel)
          return (
            <CommandItem
              key={`${m.providerId}/${m.modelId}`}
              value={modelValue(m)}
              onSelect={() => pick(m)}
              className={cn(selected && IN_USE_ROW)}
            >
              <ModelRow
                model={m}
                selected={selected}
                note={fit(m)}
                brief={expanded}
                tier={!shared.billing}
                tools={!shared.tools}
                star
              />
            </CommandItem>
          )
        })}
      </CommandGroup>
    )
  })
}

const sameKind = (p: { id: string }, model: ModelRef | null): boolean =>
  !!model && providerKind(p.id) === providerKind(model.providerId)

/** `models` with the one named like `model` first. */
const sameFirst = <M extends ModelRef>(models: M[], model: ModelRef | null): M[] => [
  ...models.filter((m) => m.modelId === model?.modelId),
  ...models.filter((m) => m.modelId !== model?.modelId),
]

export function ThinkingPage({ query, close }: PageProps) {
  const setReasoning = useStore((s) => s.setReasoning)
  const currentModelInfo = useCurrentModelInfo()
  // As the composer's picker shows it: the level it's sent at.
  const currentReasoning = levelToSend(useCurrentReasoning(), currentModelInfo ?? undefined)
  return (
    <CommandGroup heading="Thinking">
      {fuzzySort(thinkingLevels(currentModelInfo, currentReasoning), query, thinkingName).map((level) => (
        <CommandItem key={level} value={`thinking:${level}`} onSelect={() => close(() => void setReasoning(level))}>
          <ThinkingRow level={level} selected={level === currentReasoning} />
        </CommandItem>
      ))}
    </CommandGroup>
  )
}

export function PersonaPage({ query, close }: PageProps) {
  const personas = useStore((s) => s.personas)
  const setPersona = useStore((s) => s.setPersona)
  const currentPersona = useCurrentPersona()
  return (
    <CommandGroup heading="Persona">
      {fuzzyScore(query, 'None') !== null && (
        <CommandItem value="persona:none" onSelect={() => close(() => void setPersona(null))}>
          <PersonaRow persona={null} selected={!currentPersona} />
        </CommandItem>
      )}
      {fuzzySort(personas, query, (p) => p.name).map((p) => (
        <CommandItem key={p.id} value={`persona:${p.id}`} onSelect={() => close(() => void setPersona(p.id))}>
          <PersonaRow persona={p} selected={p.id === currentPersona?.id} />
        </CommandItem>
      ))}
    </CommandGroup>
  )
}

export function AlongsidePage({ query, close }: PageProps) {
  const setAlongside = useStore((s) => s.setAlongside)
  const alongsideModel = useStore((s) => s.alongside[s.currentChatId ?? ''] ?? null)
  const currentModel = useCurrentModel()
  const models = useConnectedModels()
  return (
    <CommandGroup heading="Side by side with">
      {alongsideModel && fuzzyScore(query, 'Off') !== null && (
        <CommandItem value="alongside:off" onSelect={() => close(() => setAlongside(null))}>
          <XIcon />
          Off: one reply at a time
        </CommandItem>
      )}
      {fuzzySort(
        models.filter((m) => !sameModel(m, currentModel)),
        query,
        (m) => `${m.name} ${m.modelId}`,
      ).map((m) => (
        <CommandItem
          key={`${m.providerId}/${m.modelId}`}
          value={`alongside:${m.providerId}/${m.modelId}`}
          onSelect={() => close(() => setAlongside({ providerId: m.providerId, modelId: m.modelId }))}
        >
          <ModelRow model={m} selected={sameModel(m, alongsideModel)} />
        </CommandItem>
      ))}
    </CommandGroup>
  )
}

/** Writes the selected reply (else the last) again with `model`, as another version. */
export function rerunWith(model: ModelRef): void {
  const state = useStore.getState()
  const target = rerunTarget(currentMessages(state), state.selectedMessageId)
  if (!target) return
  const ref = { providerId: model.providerId, modelId: model.modelId }
  startReply(
    () => api.messages.regenerate(target.chatId, target.id, ref).then(() => state.focusComposer()),
    target.chatId,
    ref,
  )
}

export function RerunPage({ query, close }: PageProps) {
  const models = useConnectedModels()
  return (
    <CommandGroup heading="Rerun with model">
      {fuzzySort(models, query, (m) => `${m.name} ${m.modelId}`).map((m) => (
        <CommandItem
          key={`${m.providerId}/${m.modelId}`}
          value={`rerun:${m.providerId}/${m.modelId}`}
          onSelect={() => close(() => rerunWith(m))}
        >
          <ModelRow model={m} selected={false} />
        </CommandItem>
      ))}
    </CommandGroup>
  )
}
