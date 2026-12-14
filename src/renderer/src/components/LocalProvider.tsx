import { startTransition, useActionState, useState } from 'react'
import { Loader2Icon } from 'lucide-react'
import type { LocalProviderInfo } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/api'
import { ConfirmButton, Row } from './SettingsParts'

/**
 * Connects an app serving models on this Mac (Ollama, LM Studio): it's looked for at the address
 * shown, its usual one to start, which you can change for another port or another machine.
 */
export function ConnectLocalProvider({
  provider,
  onConnected,
}: {
  provider: LocalProviderInfo
  onConnected?: () => void
}) {
  const [address, setAddress] = useState(provider.address)
  const [error, connect, connecting] = useActionState(async (): Promise<string | null> => {
    const problem = await api.providers.connect(provider.id, address)
    if (!problem) onConnected?.()
    return problem
  }, null)
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        startTransition(connect)
      }}
    >
      <p className="text-xs text-muted-foreground">{provider.about}</p>
      <div className="flex items-center gap-2">
        <Input
          aria-label={`${provider.name} address`}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          className="h-control-md flex-1 font-mono text-xs"
        />
        <Button type="submit" size="md" variant="outline" disabled={connecting}>
          {connecting && <Loader2Icon className="animate-spin" />}
          {connecting ? 'Looking…' : 'Connect'}
        </Button>
      </div>
      {error && !connecting && <p className="text-xs text-destructive">{error}</p>}
    </form>
  )
}

/**
 * A connected local app in Settings: whether it's running, Start when it isn't, and its address,
 * which Change lets you edit (connecting again there).
 */
export function LocalProviderRow({ provider }: { provider: LocalProviderInfo }) {
  const [editing, setEditing] = useState(false)
  const [problem, start, starting] = useActionState(() => api.providers.start(provider.id), null)
  const down = provider.status === 'Not running'
  if (editing) {
    return (
      <div className="px-3.5 py-3">
        <p className="mb-1 font-medium">{provider.name}</p>
        <ConnectLocalProvider provider={provider} onConnected={() => setEditing(false)} />
        <button
          type="button"
          className="mt-1 text-xs text-muted-foreground hover:text-foreground"
          onClick={() => setEditing(false)}
        >
          Cancel
        </button>
      </div>
    )
  }
  return (
    <Row
      label={provider.name}
      hint={[`${provider.status} · ${provider.models.length} models on this Mac`, !starting && problem]
        .filter(Boolean)
        .join('. ')}
    >
      <div className="flex items-center gap-1.5">
        {down && (
          <Button size="md" variant="outline" disabled={starting} onClick={() => startTransition(start)}>
            {starting && <Loader2Icon className="animate-spin" />}
            {starting ? 'Starting…' : 'Start'}
          </Button>
        )}
        <Button size="md" variant="ghost" onClick={() => setEditing(true)}>
          Address
        </Button>
        <ConfirmButton
          label="Disconnect"
          confirm="Disconnect?"
          onConfirm={() => void api.providers.disconnect(provider.id)}
        />
      </div>
    </Row>
  )
}
