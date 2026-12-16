import { useState } from 'react'
import { CheckIcon, ChevronRightIcon } from 'lucide-react'
import { providerKind } from '@shared/accounts'
import {
  groupBlocked,
  LOCAL_KINDS,
  modelHas,
  modelKey,
  providerHas,
  TOOL_GROUPS,
  type ModelTools,
  type ToolGroup,
} from '@shared/model-tools'
import type { Settings } from '@shared/settings'
import type { ModelInfo, ProviderInfo } from '@shared/types'
import { useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { ProviderLogo } from './ProviderLogo'
import { Section } from './SettingsParts'

/** What a provider's row says under its name, where its tools work differently from an API key's. */
const PROVIDER_NOTES: Record<string, string> = {
  'claude-code': 'Searches and reads pages with its own tools; searches count toward your plan’s usage',
  codex: 'Searches OpenAI’s own index of the web; searches count toward your plan’s usage',
}
const LOCAL_NOTE = 'Starts with none of ours: small models call tools badly, and their definitions fill a small window'

/**
 * Settings → Tools → Models (12.22): what each connected provider's models can use, a chip for each
 * group of tools, and a model of its own where it differs. A chat can still turn a group on or off
 * for itself, in ⌘K → Tools in this chat. See shared/model-tools.ts.
 */
export function ModelToolSettings({
  settings,
  update,
}: {
  settings: Settings
  update: (patch: Partial<Settings>) => void
}) {
  const providers = useStore((s) => s.providers).filter((p) => p.connected)
  const [open, setOpen] = useState<string | null>(null)
  /** Keeps `choices` for `key`, or drops the key when there are none left. */
  const keep = (key: string, choices: Partial<Record<ToolGroup, boolean>>): void => {
    const modelTools: ModelTools = { ...settings.modelTools, [key]: choices }
    if (Object.keys(choices).length === 0) delete modelTools[key]
    update({ modelTools })
  }
  // A model back to its provider's choice drops its own, so a later change to the provider reaches it.
  const set = (key: string, group: ToolGroup, on: boolean, same: boolean): void => {
    const rest = Object.fromEntries(Object.entries(settings.modelTools[key] ?? {}).filter(([g]) => g !== group))
    keep(key, same ? rest : { ...rest, [group]: on })
  }
  if (providers.length === 0) return null
  return (
    <Section title="Models" about="What each model can use. A chat can still change it for itself, in ⌘K">
      {providers.map((provider) => {
        const expanded = open === provider.id
        const own = provider.models.filter((m) => settings.modelTools[modelKey(m)])
        const note =
          PROVIDER_NOTES[providerKind(provider.id)] ??
          (LOCAL_KINDS.includes(providerKind(provider.id)) ? LOCAL_NOTE : null)
        return (
          <div key={provider.id} data-model-tools={provider.id} className="flex flex-col gap-2 px-3.5 py-2.5">
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setOpen(expanded ? null : provider.id)}
                className="flex min-w-0 items-center gap-1.5 text-left"
                title={expanded ? 'Hide its models' : 'Let one of its models differ'}
              >
                <ChevronRightIcon
                  className={cn(
                    'size-3.5 shrink-0 text-muted-foreground transition-transform',
                    expanded && 'rotate-90',
                  )}
                />
                <ProviderLogo logo={provider.logo} />
                <span className="truncate">{provider.name}</span>
                {own.length > 0 && (
                  <span className="shrink-0 text-2xs text-muted-foreground">
                    · {own.length === 1 ? '1 model differs' : `${own.length} models differ`}
                  </span>
                )}
              </button>
              <Chips
                label={provider.name}
                has={(group) => providerHas(group, provider.id, settings)}
                blocked={(group) => groupBlocked(group, provider)}
                onChange={(group, on) => set(provider.id, group, on, false)}
              />
            </div>
            {note && <p className="pl-5 text-2xs text-muted-foreground">{note}</p>}
            {expanded && (
              <div className="ml-5 flex flex-col divide-y rounded-lg border">
                {provider.models.map((model) => (
                  <ModelChips
                    key={model.modelId}
                    provider={provider}
                    model={model}
                    settings={settings}
                    set={set}
                    reset={() => keep(modelKey(model), {})}
                  />
                ))}
              </div>
            )}
          </div>
        )
      })}
    </Section>
  )
}

/** One of a provider's models: its own chips, the provider's choice where it has none. */
function ModelChips({
  provider,
  model,
  settings,
  set,
  reset,
}: {
  provider: ProviderInfo
  model: ModelInfo
  settings: Settings
  set: (key: string, group: ToolGroup, on: boolean, same: boolean) => void
  /** Back to its provider's choices. */
  reset: () => void
}) {
  const key = modelKey(model)
  const differs = !!settings.modelTools[key]
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-3 py-2">
      <span className="min-w-0 truncate text-xs">
        {model.name}
        {differs && (
          <button
            type="button"
            className="ml-1.5 text-2xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            onClick={reset}
          >
            Same as {provider.name}
          </button>
        )}
      </span>
      <Chips
        label={model.name}
        small
        has={(group) => modelHas(group, model, settings)}
        blocked={(group) => groupBlocked(group, provider, model)}
        // Back to the provider's choice, it drops its own for that group.
        onChange={(group, on) => set(key, group, on, on === providerHas(group, provider.id, settings))}
      />
    </div>
  )
}

/** A chip for each group: on (ticked), off, or greyed with why it can't be. */
function Chips({
  label,
  has,
  blocked,
  onChange,
  small = false,
}: {
  label: string
  has: (group: ToolGroup) => boolean
  blocked: (group: ToolGroup) => string | null
  onChange: (group: ToolGroup, on: boolean) => void
  small?: boolean
}) {
  return (
    <div role="group" aria-label={`What ${label} can use`} className="flex flex-wrap gap-1">
      {TOOL_GROUPS.map((group) => {
        const why = blocked(group.id)
        const on = !why && has(group.id)
        return (
          <button
            key={group.id}
            type="button"
            aria-pressed={on}
            aria-disabled={!!why || undefined}
            title={why ?? `${group.name}: ${group.about}. ${on ? 'On' : 'Off'}`}
            onClick={() => !why && onChange(group.id, !on)}
            className={cn(
              'flex items-center gap-1 rounded-full border px-2 text-xs whitespace-nowrap',
              small ? 'h-control-xs' : 'h-control-sm',
              on
                ? 'border-input bg-accent text-foreground hover:bg-pressed'
                : 'border-dashed text-muted-foreground hover:bg-muted hover:text-foreground',
              why &&
                'cursor-not-allowed border-transparent opacity-45 hover:bg-transparent hover:text-muted-foreground',
            )}
          >
            {on && <CheckIcon className="size-3" />}
            {group.name}
          </button>
        )
      })}
    </div>
  )
}
