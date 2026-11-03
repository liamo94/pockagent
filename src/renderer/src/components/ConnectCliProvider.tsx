import { useState } from 'react'
import { Loader2Icon } from 'lucide-react'
import type { CliProviderInfo } from '@shared/types'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'

/**
 * Connects a command-line app you've installed and signed in to (Claude Code), so chats count
 * against your subscription.
 */
export function ConnectCliProvider({ provider, onConnected }: { provider: CliProviderInfo; onConnected?: () => void }) {
  const [error, setError] = useState<string | null>(null)
  const [connecting, setConnecting] = useState(false)

  const connect = async (): Promise<void> => {
    setConnecting(true)
    setError(null)
    const problem = await api.providers.connect(provider.id)
    setConnecting(false)
    if (problem) setError(problem)
    else onConnected?.()
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">{provider.about}</p>
        <Button size="sm" variant="outline" disabled={connecting} onClick={() => void connect()}>
          {connecting && <Loader2Icon className="animate-spin" />}
          {connecting ? 'Connecting…' : 'Connect'}
        </Button>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
