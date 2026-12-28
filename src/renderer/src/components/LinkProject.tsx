import { useEffect, useState } from 'react'
import { FolderIcon } from 'lucide-react'
import { providerKind } from '@shared/accounts'
import { folderName, shortPath } from '@shared/folders'
import { HARNESSES } from '@shared/needs-harness'
import type { LinkProjectPart, ModelInfo } from '@shared/types'
import { Button } from '@/components/ui/button'
import { api, reportErrors } from '@/lib/api'
import { useCurrentChat, useStore } from '@/lib/store'

/**
 * The model said this chat wants a project it isn't linked to (shared/link-project.ts). The note
 * names the folder its name matches among those you've used, with one button that links it and
 * sends your last message again there: in the chat's own model when that's Claude Code or Codex,
 * else in Claude Code, which can change the files (9.17); without either, it only links. Choose
 * another… (or Link project…, when nothing matched) opens Link project… with the name typed in.
 */
export function LinkProjectNote({
  chatId,
  messageId,
  part,
}: {
  chatId: string
  messageId: string
  part: LinkProjectPart
}) {
  const chat = useCurrentChat()
  const home = useStore((s) => s.home)
  // Its buttons are for the chat as it is now: on the latest reply, while it still has no project.
  const latest = useStore((s) => s.messages[chatId]?.at(-1)?.id === messageId)
  const [folder, setFolder] = useState<string | null | undefined>()
  const [harness, setHarness] = useState<Pick<ModelInfo, 'providerId' | 'name'> | null | undefined>()
  const [busy, setBusy] = useState(false)
  // Linked, but carrying on failed (a reply running, Claude Code gone): the note stays, with Continue.
  const [stuck, setStuck] = useState<'here' | 'harness' | null>(null)
  useEffect(() => {
    let current = true
    reportErrors(api.folders.matchProject(part.name).then((f) => current && setFolder(f)))
    reportErrors(api.chats.harnessModel().then((m) => current && setHarness(m)))
    return () => {
      current = false
    }
  }, [part.name])
  // Once the chat has a project, the folder line in the chat says so.
  if (folder === undefined || harness === undefined || !chat || (chat.folder && !stuck)) return null
  const name = folder ? folderName(folder) : part.name
  const works = HARNESSES.includes(providerKind(chat.model.providerId))
  const agent = harness && providerKind(harness.providerId) === 'codex' ? 'Codex' : 'Claude Code'
  const store = useStore.getState()
  const go = async (then: 'here' | 'harness' | null): Promise<void> => {
    if (!folder || busy) return
    setBusy(true)
    let linked = !!chat.folder
    try {
      if (!linked) await store.setFolder(folder)
      linked = true
      if (then) await api.chats.continueAfterLink(chatId, then === 'harness')
      setStuck(null)
    } catch (error) {
      if (linked && then) setStuck(then)
      throw error
    } finally {
      setBusy(false)
    }
  }
  const link = (then: 'here' | 'harness' | null): void => reportErrors(go(then))
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border px-2.5 py-2 text-xs">
      <div className="flex items-start gap-1.5">
        <FolderIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
        <span>
          {stuck ? (
            <>Linked {name}, but the reply couldn’t carry on there. </>
          ) : folder ? (
            <>
              This chat isn’t linked to a project, so it can’t see {name}’s files.{' '}
              <span className="text-muted-foreground">{shortPath(folder, home)}</span>
            </>
          ) : (
            <>
              This chat isn’t linked to a project, and “{part.name}” isn’t one you’ve used. Link its folder to work on
              its files.
            </>
          )}
          {folder && part.asks && (stuck || works || harness) && (
            <> The reply after linking asks before each change, as this chat read outside text, like a page.</>
          )}
        </span>
      </div>
      {latest && stuck && (
        <div className="flex flex-wrap gap-1.5 pl-5">
          <Button size="sm" disabled={busy} onClick={() => link(stuck)}>
            Continue
          </Button>
        </div>
      )}
      {latest && !stuck && (
        <div className="flex flex-wrap gap-1.5 pl-5">
          {folder &&
            (works ? (
              <Button size="sm" disabled={busy} onClick={() => link('here')}>
                Link {name} and continue
              </Button>
            ) : harness ? (
              <Button size="sm" disabled={busy} onClick={() => link('harness')}>
                Link {name} and continue in {agent}
              </Button>
            ) : (
              <Button size="sm" disabled={busy} onClick={() => link(null)}>
                Link {name}
              </Button>
            ))}
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => store.openPalette('folder', part.name)}>
            {folder ? 'Choose another…' : 'Link project…'}
          </Button>
        </div>
      )}
    </div>
  )
}
