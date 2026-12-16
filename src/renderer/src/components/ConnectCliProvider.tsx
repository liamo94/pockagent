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
export function ConnectCliProvider({
  provider,
  onConnected,
  about = provider.about,
  primary = false,
}: {
  provider: CliProviderInfo
  onConnected?: () => void
  /** What it says beside the button; the welcome words it for you (12.16). */
  about?: string
  /** The recommended way in: a filled button. */
  primary?: boolean
}) {
  // The last try's problem, or null.
  const [error, connect, connecting] = useActionState(async (): Promise<string | null> => {
    const problem = await api.providers.connect(provider.id)
    if (!problem) onConnected?.()
    return problem
  }, null)

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        {about && <p className="text-xs text-muted-foreground">{about}</p>}
        <Button
          size="md"
          variant={primary ? 'default' : 'outline'}
          className="ml-auto shrink-0"
          disabled={connecting}
          // Which one, for VoiceOver, as Settings lists several Connect buttons (12.32).
          aria-label={connecting ? `Connecting ${provider.name}…` : `Connect ${provider.name}`}
          onClick={() => startTransition(connect)}
        >
          {connecting && <Spinner />}
          {connecting ? 'Connecting…' : 'Connect'}
        </Button>
      </div>
      {error && !connecting && <FieldError>{error}</FieldError>}
    </div>
  )
}
