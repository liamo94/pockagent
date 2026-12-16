import { startTransition, useActionState, useState } from 'react'
import type { LocalProviderInfo } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { api } from '@/lib/api'
import { FieldError } from './ErrorBox'
import { ConfirmButton, ConnectedBadge, Row } from './SettingsParts'
import { ProviderLogo } from './ProviderLogo'

/**
 * Connects an app serving models on this Mac (Ollama, LM Studio): it's looked for at the address
 * shown, its usual one to start, which you can change for another port or another machine.
 */
export function ConnectLocalProvider({
  provider,
  onConnected,
  about = provider.about,
}: {
  provider: LocalProviderInfo
  onConnected?: () => void
  /** What it says above the address; none in the welcome, whose row says it already (12.16). */
  about?: string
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
      {about && <p className="text-xs text-muted-foreground">{about}</p>}
      <div className="flex items-center gap-2">
        <Input
          aria-label={`${provider.name} address`}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          className="h-control-md flex-1 font-mono text-xs"
        />
        <Button
          type="submit"
          size="md"
          variant="outline"
          disabled={connecting}
          // Which one, for VoiceOver, as Settings lists several Connect buttons (12.32).
          aria-label={connecting ? `Looking for ${provider.name}…` : `Connect ${provider.name}`}
        >
          {connecting && <Spinner />}
          {connecting ? 'Looking…' : 'Connect'}
        </Button>
      </div>
      {error && !connecting && <FieldError>{error}</FieldError>}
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
        <p className="mb-1 flex items-center gap-2.5 font-medium">
          <ProviderLogo logo={provider.logo} className="size-4" />
          {provider.name}
        </p>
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
      icon={<ProviderLogo logo={provider.logo} className="size-4" />}
      badge={!down && !problem && <ConnectedBadge />}
      hint={[`${provider.status} · ${provider.models.length} models on this Mac`, !starting && problem]
        .filter(Boolean)
        .join('. ')}
    >
      <div className="flex items-center gap-1.5">
        {down && (
          <Button size="md" variant="outline" disabled={starting} onClick={() => startTransition(start)}>
            {starting && <Spinner />}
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
