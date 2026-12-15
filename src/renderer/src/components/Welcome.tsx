import { chooseBackup } from '@/lib/data'
import type { CliProviderInfo, KeyProviderInfo, LocalProviderInfo } from '@shared/types'
import { useStore } from '@/lib/store'
import { AddKeyForm } from './AddKeyForm'
import { ConnectCliProvider } from './ConnectCliProvider'
import { ConnectLocalProvider } from './LocalProvider'
import { Mascot } from './Mascot'
import { ProviderLogo } from './ProviderLogo'

/** First run: nothing connected yet, so offer a key, Claude Code or a local app right here instead of in Settings. */
export function Welcome() {
  const providers = useStore((s) => s.providers)
  const focusComposer = useStore((s) => s.focusComposer)
  const keyProviders = providers.filter((p): p is KeyProviderInfo => p.auth === 'api-key')
  const cliProviders = providers.filter((p): p is CliProviderInfo => p.auth === 'cli')
  const localProviders = providers.filter((p): p is LocalProviderInfo => p.auth === 'local')
  return (
    <div className="flex flex-1 items-center justify-center overflow-y-auto p-6">
      <div className="w-full max-w-sm">
        <Mascot className="mb-3 w-14" />
        <h1 className="text-base font-semibold">Welcome to pockagent</h1>
        <p className="mt-1 mb-4 text-muted-foreground">Add an API key to start chatting. You can add others later.</p>
        <AddKeyForm providers={keyProviders} onAdded={focusComposer} />
        {cliProviders.map((p) => (
          <div key={p.id}>
            <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
              <div className="h-px flex-1 bg-border" />
              <span className="flex items-center gap-1.5">
                <ProviderLogo logo={p.logo} className="size-3" />
                or use {p.name}
              </span>
              <div className="h-px flex-1 bg-border" />
            </div>
            <ConnectCliProvider provider={p} onConnected={focusComposer} />
          </div>
        ))}
        {localProviders.length > 0 && (
          <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
            <div className="h-px flex-1 bg-border" />
            or run models on this Mac
            <div className="h-px flex-1 bg-border" />
          </div>
        )}
        <div className="flex flex-col gap-4">
          {localProviders.map((p) => (
            <div key={p.id}>
              <p className="mb-1 flex items-center gap-1.5 text-xs font-medium">
                <ProviderLogo logo={p.logo} className="size-3" />
                {p.name}
              </p>
              <ConnectLocalProvider provider={p} onConnected={focusComposer} />
            </div>
          ))}
        </div>
        {/* A new Mac (11.7): your chats come back from a backup; keys are entered again here. */}
        <button
          type="button"
          onClick={chooseBackup}
          className="mt-6 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
        >
          Restore your chats from a backup…
        </button>
      </div>
    </div>
  )
}
