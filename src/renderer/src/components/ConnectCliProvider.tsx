import { startTransition, useActionState } from 'react'
import { Loader2Icon } from 'lucide-react'
import type { CliProviderInfo } from '@shared/types'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'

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
          {connecting && <Loader2Icon className="animate-spin" />}
          {connecting ? 'Connecting…' : 'Connect'}
        </Button>
      </div>
      {error && !connecting && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
