import type { ReactNode } from 'react'
import { CheckIcon, ChevronDownIcon, KeyRoundIcon } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { runCommand } from '@/lib/commands'
import { billingNote, formatLimits, modelName, sameModel } from '@/lib/format'
import { useCurrentModel, useCurrentProvider, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { costTier, formatPrice, type CostTier } from '@shared/pricing'
import type { ModelInfo } from '@shared/types'

const TIER_STYLE: Record<CostTier | 'Your plan', string> = {
  'Your plan': 'text-teal-text',
  Cheap: 'text-teal-text',
  Mid: 'text-muted-foreground',
  Pricey: 'text-amber-600 dark:text-amber-400',
  'Very expensive': 'text-destructive',
}

/** A model with its cost label and what it's good for. Hover shows the exact price. */
export function ModelRow({ model, selected }: { model: ModelInfo; selected: boolean }) {
  const tier = model.billing === 'plan' ? 'Your plan' : model.price && costTier(model.price)
  return (
    <div
      className="flex min-w-0 flex-1 flex-col gap-0.5"
      title={[
        model.billing === 'plan'
          ? 'Counts against your Claude plan’s usage limits'
          : model.price && formatPrice(model.price),
        model.limits && formatLimits(model.limits),
      ]
        .filter(Boolean)
        .join('\n')}
    >
      <div className="flex items-center gap-2">
        <span className="flex-1 truncate">{model.name}</span>
        {tier && <span className={cn('shrink-0 text-[11px]', TIER_STYLE[tier])}>{tier}</span>}
        {selected && <CheckIcon className="size-3.5 shrink-0 text-teal" />}
      </div>
      {model.about && <span className="line-clamp-2 text-[11px] text-muted-foreground">{model.about}</span>}
    </div>
  )
}

function PickerButton({ label, children }: { label: string; children: ReactNode }) {
  return (
    <DropdownMenuTrigger asChild>
      <button
        type="button"
        aria-label={label}
        className="flex max-w-44 min-w-0 items-center gap-1 rounded-md px-1.5 py-1 text-xs whitespace-nowrap text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <span className="truncate">{children}</span>
        <ChevronDownIcon className="size-3 shrink-0" />
      </button>
    </DropdownMenuTrigger>
  )
}

/** Which company (or Claude Code) the chat uses, plus a way to connect another. */
export function ProviderPicker() {
  const providers = useStore((s) => s.providers)
  const setProvider = useStore((s) => s.setProvider)
  const current = useCurrentProvider()
  const missing = providers.filter((p) => !p.connected)

  return (
    <DropdownMenu>
      <PickerButton label="Provider">{current?.name ?? 'Provider'}</PickerButton>
      <DropdownMenuContent side="top" align="start" className="w-64">
        {providers
          .filter((p) => p.connected)
          .map((p) => (
            <DropdownMenuItem key={p.id} onSelect={() => void setProvider(p.id)}>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span>{p.name}</span>
                <span className="text-[11px] text-muted-foreground">{billingNote(p)}</span>
              </div>
              {p.id === current?.id && <CheckIcon className="size-3.5 shrink-0 text-teal" />}
            </DropdownMenuItem>
          ))}
        {missing.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => runCommand('open-settings')}>
              <KeyRoundIcon className="size-3.5" />
              Add {missing.map((p) => p.name).join(', ')}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The current provider's models, with cost labels. */
export function ModelPicker() {
  const setModel = useStore((s) => s.setModel)
  const current = useCurrentModel()
  const provider = useCurrentProvider()
  const models = provider?.models ?? []

  return (
    <DropdownMenu>
      <PickerButton label="Model">{modelName(models, current)}</PickerButton>
      <DropdownMenuContent side="top" align="start" className="max-h-[60vh] w-80 overflow-y-auto">
        {models.map((model) => (
          <DropdownMenuItem key={model.modelId} onSelect={() => void setModel(model)}>
            <ModelRow model={model} selected={sameModel(model, current)} />
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
