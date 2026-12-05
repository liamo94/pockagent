import type { CliProviderInfo, KeyProviderInfo } from '@shared/types'
import { useStore } from '@/lib/store'
import { AddKeyForm } from './AddKeyForm'
import { ConnectCliProvider } from './ConnectCliProvider'
import { Mascot } from './Mascot'

/** First run: nothing connected yet, so offer a key or Claude Code right here instead of in Settings. */
export function Welcome() {
  const providers = useStore((s) => s.providers)
  const focusComposer = useStore((s) => s.focusComposer)
  const keyProviders = providers.filter((p): p is KeyProviderInfo => p.auth === 'api-key')
  const cliProviders = providers.filter((p): p is CliProviderInfo => p.auth === 'cli')
  return (
    <div className="flex flex-1 items-center justify-center overflow-y-auto p-6">
      <div className="w-full max-w-sm">
        <Mascot className="mb-3 w-14" />
        <h1 className="text-base font-semibold">Welcome to pockagent</h1>
        <p className="mt-1 mb-4 text-muted-foreground">
          Add an Anthropic or OpenAI API key to start chatting. You can add the other one later.
        </p>
        <AddKeyForm providers={keyProviders} onAdded={focusComposer} />
        {cliProviders.map((p) => (
          <div key={p.id}>
            <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
              <div className="h-px flex-1 bg-border" />
              or use {p.name}
              <div className="h-px flex-1 bg-border" />
            </div>
            <ConnectCliProvider provider={p} onConnected={focusComposer} />
          </div>
        ))}
      </div>
    </div>
  )
}
