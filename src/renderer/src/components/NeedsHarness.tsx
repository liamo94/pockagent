import { useEffect, useState } from 'react'
import { HammerIcon } from 'lucide-react'
import { providerKind } from '@shared/accounts'
import type { ModelInfo } from '@shared/types'
import { Button } from '@/components/ui/button'
import { api, reportErrors } from '@/lib/api'
import { useCurrentChat, useStore } from '@/lib/store'

/**
 * The model said this reply needed files changed in the chat's folder, which it can't do (9.17):
 * Continue in Claude Code moves the chat there, working in the folder, and sends your last message
 * again; Continue on… hands it to another app (8.8). Without Claude Code, a way to connect it.
 */
export function NeedsHarnessNote({ chatId, messageId }: { chatId: string; messageId: string }) {
  const chat = useCurrentChat()
  // Its buttons are for the chat as it is now: on the latest reply only.
  const latest = useStore((s) => s.messages[chatId]?.at(-1)?.id === messageId)
  const [model, setModel] = useState<Pick<ModelInfo, 'providerId' | 'modelId' | 'name'> | null | undefined>()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let current = true
    reportErrors(api.chats.harnessModel().then((m) => current && setModel(m)))
    return () => {
      current = false
    }
  }, [])
  const folder = chat?.folder?.split('/').filter(Boolean).at(-1) ?? 'this folder'
  // Codex (9.13) when it's the one you used last, else Claude Code.
  const harness = model && providerKind(model.providerId) === 'codex' ? 'Codex' : 'Claude Code'
  const store = useStore.getState()
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border px-2.5 py-2 text-xs">
      <div className="flex items-start gap-1.5">
        <HammerIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
        <span>
          This model can’t change the files in {folder}.{' '}
          {model ? `${harness} can: ${model.name} works in the folder, asking before it changes anything.` : ''}
        </span>
      </div>
      {latest && (
        <div className="flex flex-wrap gap-1.5 pl-5">
          {model ? (
            <Button
              size="sm"
              className="h-7"
              disabled={busy}
              onClick={() => {
                setBusy(true)
                reportErrors(api.chats.continueInClaudeCode(chatId).finally(() => setBusy(false)))
              }}
            >
              Continue in {harness}
            </Button>
          ) : (
            model === null && (
              <Button size="sm" variant="outline" className="h-7" onClick={() => store.showSetting('Providers')}>
                Connect Claude Code…
              </Button>
            )
          )}
          <Button size="sm" variant="ghost" className="h-7" onClick={() => store.openPalette('continue')}>
            Continue on…
          </Button>
        </div>
      )}
    </div>
  )
}
