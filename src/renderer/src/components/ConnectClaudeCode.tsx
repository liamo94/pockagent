import { useState } from 'react'
import { Loader2Icon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'

/** Uses the Claude Code you've installed and signed in to, so chats count against your Claude plan. */
export function ConnectClaudeCode({ onConnected }: { onConnected?: () => void }) {
  const [error, setError] = useState<string | null>(null)
  const [connecting, setConnecting] = useState(false)

  const connect = async (): Promise<void> => {
    setConnecting(true)
    setError(null)
    const problem = await api.providers.connectClaudeCode()
    setConnecting(false)
    if (problem) setError(problem)
    else onConnected?.()
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          Chat with your Claude subscription through the Claude Code app on this Mac. Tools stay off: it only chats.
        </p>
        <Button size="sm" variant="outline" disabled={connecting} onClick={() => void connect()}>
          {connecting && <Loader2Icon className="animate-spin" />}
          {connecting ? 'Connecting…' : 'Connect'}
        </Button>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
