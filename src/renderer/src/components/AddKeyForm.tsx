import { startTransition, useActionState, useState } from 'react'
import { Loader2Icon } from 'lucide-react'
import { isExtraKey, MAX_KEY_NAME } from '@shared/accounts'
import { withArticle } from '@shared/format'
import type { KeyProviderInfo, ProviderId } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'

interface Failure {
  providerId: ProviderId
  message: string
}

/**
 * Paste a key, test it with a small request, save it. Used on first run and in Settings. A provider
 * that has a key already takes another, with a name to tell them apart (8.16a): "Work".
 */
export function AddKeyForm({ providers: all, onAdded }: { providers: KeyProviderInfo[]; onAdded?: () => void }) {
  // Each provider once: a second key is added from its first.
  const providers = all.filter((p) => !isExtraKey(p.id))
  const [providerId, setProviderId] = useState<ProviderId>(
    (providers.find((p) => !p.connected) ?? providers[0])?.id ?? 'anthropic',
  )
  const [key, setKey] = useState('')
  const [name, setName] = useState('')
  // What went wrong testing the last key, kept with its provider so switching tabs hides it.
  const [failure, test, testing] = useActionState(
    async (
      _: Failure | null,
      tried: { providerId: ProviderId; key: string; name: string },
    ): Promise<Failure | null> => {
      const problem = await api.providers.addKey(tried.providerId, tried.key, tried.name)
      if (problem) return { providerId: tried.providerId, message: problem }
      setKey('')
      setName('')
      onAdded?.()
      return null
    },
    null,
  )
  const provider = providers.find((p) => p.id === providerId)
  const error = !testing && failure?.providerId === providerId ? failure.message : null
  const another = !!provider?.connected

  if (!provider) return null

  return (
    <form
      className="flex flex-col gap-2.5"
      onSubmit={(e) => {
        e.preventDefault()
        startTransition(() => test({ providerId, key, name: another ? name : '' }))
      }}
    >
      {providers.length > 1 && (
        <div className="flex gap-1 rounded-lg bg-muted p-0.5">
          {providers.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setProviderId(p.id)}
              className={cn(
                'flex-1 rounded-md py-1 text-xs font-medium text-muted-foreground',
                p.id === providerId && 'bg-card text-foreground shadow-sm',
              )}
            >
              {p.kindName}
            </button>
          ))}
        </div>
      )}
      {another && (
        <div className="flex flex-col gap-1">
          <Input
            autoFocus
            aria-label="Key name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Name, like Work"
            maxLength={MAX_KEY_NAME}
            className="text-xs"
          />
          <p className="text-[11px] text-muted-foreground">
            You have {withArticle(provider.kindName)} key. This one is added beside it, as “{provider.kindName} ·{' '}
            {name.trim() || 'Work'}”, with its own models, usage and limit.
          </p>
        </div>
      )}
      <Input
        autoFocus={!another}
        type="password"
        value={key}
        onChange={(e) => setKey(e.target.value)}
        placeholder={provider.keyPlaceholder}
        className="font-mono text-xs"
      />
      {error && <p className="text-xs text-destructive">{error}</p>}
      {provider.keyNote && <p className="text-xs text-amber-700 dark:text-amber-400">{provider.keyNote}</p>}
      <div className="flex items-center justify-between gap-2">
        <a
          href={provider.keyUrl}
          target="_blank"
          rel="noreferrer"
          className="text-xs text-teal-text underline-offset-2 hover:underline"
        >
          Get {withArticle(provider.kindName)} key
        </a>
        <Button type="submit" size="sm" disabled={!key.trim() || (another && !name.trim()) || testing}>
          {testing && <Loader2Icon className="animate-spin" />}
          {testing ? 'Testing…' : 'Test & save'}
        </Button>
      </div>
      <p className="text-[11px] text-muted-foreground">
        Keys are encrypted with your macOS Keychain and never leave this Mac except to call the provider.
      </p>
    </form>
  )
}
