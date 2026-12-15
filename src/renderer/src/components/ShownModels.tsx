import { useEffect, useState } from 'react'
import { CheckIcon } from 'lucide-react'
import { fuzzySort } from '@shared/fuzzy'
import { costTier, formatPrice } from '@shared/pricing'
import type { KeyProviderInfo, ModelInfo } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Loading } from '@/components/ui/spinner'
import { api, reportErrors } from '@/lib/api'
import { cn } from '@/lib/utils'
import { EmptyState, quoted } from './EmptyState'

/**
 * Which of a provider's models the pickers list, for one with more than they can show (OpenRouter).
 * It starts with a short list; ticking a model adds it, and Reset goes back to the short list.
 */
export function ShownModels({ provider }: { provider: KeyProviderInfo }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button size="md" variant="outline" onClick={() => setOpen(true)}>
        Choose models
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        {/* The theme's background lets the window's blur through, so the dialog uses the popover's. */}
        <DialogContent className="gap-3 bg-popover p-4 sm:max-w-lg">
          {open && <ModelChooser provider={provider} />}
        </DialogContent>
      </Dialog>
    </>
  )
}

function ModelChooser({ provider }: { provider: KeyProviderInfo }) {
  const [all, setAll] = useState<ModelInfo[] | null>(null)
  const [query, setQuery] = useState('')
  useEffect(() => {
    reportErrors(api.providers.allModels(provider.id).then(setAll))
  }, [provider.id])
  // What the pickers list now, from main, so a change shows once it's saved.
  const shown = new Set(provider.models.map((m) => m.modelId))
  const save = (ids: string[] | null): void => reportErrors(api.providers.showModels(provider.id, ids))
  const toggle = (id: string): void => save(shown.has(id) ? [...shown].filter((s) => s !== id) : [...shown, id])
  // Listed ones first, then the rest newest first, until you search.
  const models = all
    ? query
      ? fuzzySort(all, query, (m) => `${m.name} ${m.modelId}`)
      : [...all].sort((a, b) => Number(shown.has(b.modelId)) - Number(shown.has(a.modelId)))
    : []
  return (
    <>
      <DialogHeader>
        <DialogTitle>{provider.name} models</DialogTitle>
        <DialogDescription>
          Tick the ones to list in the model pickers.{all && ` ${shown.size} of ${all.length} listed.`}
        </DialogDescription>
      </DialogHeader>
      <Input
        autoFocus
        aria-label="Search models"
        placeholder="Search, e.g. llama or :free"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="-mx-1 max-h-[50vh] overflow-y-auto">
        {models.map((m) => (
          <button
            key={m.modelId}
            type="button"
            role="checkbox"
            aria-checked={shown.has(m.modelId)}
            onClick={() => toggle(m.modelId)}
            title={[m.price && formatPrice(m.price), m.about].filter(Boolean).join('\n')}
            className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm hover:bg-muted active:bg-pressed"
          >
            <span
              className={cn(
                'flex size-4 shrink-0 items-center justify-center rounded-sm border',
                shown.has(m.modelId) && 'border-brand bg-brand text-on-brand',
              )}
            >
              {shown.has(m.modelId) && <CheckIcon className="size-3" />}
            </span>
            <span className="min-w-0 flex-1 truncate">{m.name}</span>
            <span className="shrink-0 text-2xs text-muted-foreground">
              {m.price ? (m.price.input === 0 && m.price.output === 0 ? 'Free' : costTier(m.price)) : ''}
            </span>
          </button>
        ))}
        {!all && <Loading label={`Getting ${provider.name}’s models…`} />}
        {all && models.length === 0 && (
          <EmptyState
            title={query ? `No models match ${quoted(query)}` : `${provider.name} lists no models`}
            action={
              query && (
                <Button size="sm" variant="outline" onClick={() => setQuery('')}>
                  Clear search
                </Button>
              )
            }
          />
        )}
      </div>
      <div className="flex justify-end">
        <Button size="md" variant="ghost" onClick={() => save(null)}>
          Reset to the short list
        </Button>
      </div>
    </>
  )
}
