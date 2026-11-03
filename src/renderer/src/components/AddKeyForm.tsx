import { useState } from 'react'
import { Loader2Icon } from 'lucide-react'
import type { KeyProviderId, KeyProviderInfo } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'

/** Paste a key, test it with a small request, save it. Used on first run and in Settings. */
export function AddKeyForm({ providers, onAdded }: { providers: KeyProviderInfo[]; onAdded?: () => void }) {
  const [providerId, setProviderId] = useState<KeyProviderId>(providers[0]?.id ?? 'anthropic')
  const [key, setKey] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [testing, setTesting] = useState(false)
  const provider = providers.find((p) => p.id === providerId)

  const submit = async (): Promise<void> => {
    setTesting(true)
    setError(null)
    const problem = await api.providers.addKey(providerId, key)
    setTesting(false)
    if (problem) {
      setError(problem)
      return
    }
    setKey('')
    onAdded?.()
  }

  if (!provider) return null

  return (
    <form
      className="flex flex-col gap-2.5"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      {providers.length > 1 && (
        <div className="flex gap-1 rounded-lg bg-muted p-0.5">
          {providers.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                setProviderId(p.id)
                setError(null)
              }}
              className={cn(
                'flex-1 rounded-md py-1 text-xs font-medium text-muted-foreground',
                p.id === providerId && 'bg-card text-foreground shadow-sm',
              )}
            >
              {p.name}
            </button>
          ))}
        </div>
      )}
      <Input
        autoFocus
        type="password"
        value={key}
        onChange={(e) => setKey(e.target.value)}
        placeholder={provider.keyPlaceholder}
        className="font-mono text-xs"
      />
      {error && <p className="text-xs text-destructive">{error}</p>}
      <div className="flex items-center justify-between gap-2">
        <a
          href={provider.keyUrl}
          target="_blank"
          rel="noreferrer"
          className="text-xs text-teal-text underline-offset-2 hover:underline"
        >
          Get an {provider.name} key
        </a>
        <Button type="submit" size="sm" disabled={!key.trim() || testing}>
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
