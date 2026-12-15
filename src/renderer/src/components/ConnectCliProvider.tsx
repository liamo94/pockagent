import { startTransition, useActionState } from 'react'
import type { CliProviderInfo } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { api } from '@/lib/api'
import { FieldError } from './ErrorBox'

/**
 * Connects a command-line app you've installed and signed in to (Claude Code), so chats count
 * against your subscription, or one built into the Mac (Apple Intelligence).
 */
export function ConnectCliProvider({ provider, onConnected }: { provider: CliProviderInfo; onConnected?: () => void }) {
  // The last try's problem, or null.
  const [error, connect, connecting] = useActionState(async (): Promise<string | null> => {
    const problem = await api.providers.connect(provider.id)
    if (!problem) onConnected?.()
    return problem
  }, null)

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">{provider.about}</p>
        <Button size="md" variant="outline" disabled={connecting} onClick={() => startTransition(connect)}>
          {connecting && <Spinner />}
          {connecting ? 'Connecting…' : 'Connect'}
        </Button>
      </div>
      {error && !connecting && <FieldError>{error}</FieldError>}
    </div>
  )
}
