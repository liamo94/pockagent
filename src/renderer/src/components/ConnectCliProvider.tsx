import { startTransition, useActionState } from 'react'
import { Loader2Icon } from 'lucide-react'
import type { CliProviderInfo } from '@shared/types'
import { Button } from '@/components/ui/button'
import { api, reportErrors } from '@/lib/api'

/**
 * Connects a command-line app you've installed and signed in to (Claude Code), so chats count
 * against your subscription, or one you set up first (Apple Intelligence's shortcut), whose steps
 * show above Connect.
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
      {provider.setup && (
        <div className="flex flex-col gap-1.5 text-xs text-muted-foreground">
          <ol className="list-decimal pl-4">
            {provider.setup.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          {provider.setup.link && (
            <div>
              <Button
                size="sm"
                variant="ghost"
                className="text-teal-text"
                onClick={() => reportErrors(api.window.openLink(provider.setup!.link!.url))}
              >
                {provider.setup.link.label}
              </Button>
            </div>
          )}
        </div>
      )}
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">{provider.about}</p>
        <Button size="sm" variant="outline" disabled={connecting} onClick={() => startTransition(connect)}>
          {connecting && <Loader2Icon className="animate-spin" />}
          {connecting ? 'Connecting…' : 'Connect'}
        </Button>
      </div>
      {error && !connecting && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
