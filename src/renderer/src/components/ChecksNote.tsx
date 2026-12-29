import { CircleCheckIcon, CircleXIcon, XIcon } from 'lucide-react'
import { useEffect } from 'react'
import { currentFilesFolder } from '@shared/command-context'
import { checksNoticeText } from '@shared/git'
import { watchedPr } from '@shared/worktrees'
import { Button } from '@/components/ui/button'
import { api, reportErrors } from '@/lib/api'
import { useFixIt } from '@/lib/fix-it'
import { useCurrentChat, useStore } from '@/lib/store'

/**
 * "#518's checks passed", or "#518: Check failed" (15.5): a quiet line above the composer when a
 * chat's pull request's checks have finished, with its run (or the pull request) a click away. ×
 * closes it; a new commit or run takes it away too. Seeing it here is what clears the row's mark.
 * A failed one has Fix it (15.7), which sends the failing lines for the chat to fix.
 */
export function ChecksNote() {
  const chat = useCurrentChat()
  const pr = watchedPr(chat?.worktree)
  const notice = pr?.state === 'OPEN' && !chat?.archivedAt ? pr.checksNotice : undefined
  const unseen = !!notice && !notice.seen && !notice.dismissed
  const chatId = chat?.id
  const folder = useStore(currentFilesFolder)
  const { fixing, fix } = useFixIt()
  useEffect(() => {
    if (!unseen || !chatId) return
    const seen = (): void => {
      if (document.visibilityState === 'visible') reportErrors(api.chats.checksNotice(chatId, 'seen'))
    }
    seen()
    document.addEventListener('visibilitychange', seen)
    return () => document.removeEventListener('visibilitychange', seen)
  }, [unseen, chatId])
  if (!chat || !pr || !notice || notice.dismissed) return null
  const failed = notice.checks === 'failing'
  const Icon = failed ? CircleXIcon : CircleCheckIcon
  return (
    <div
      role="status"
      className="mx-auto mb-2 flex max-w-reading flex-wrap items-center gap-x-2 gap-y-1.5 rounded-lg border border-border bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground"
    >
      <Icon className="size-3.5 shrink-0" style={{ color: failed ? 'var(--tag-0)' : 'var(--tag-2)' }} />
      <span className="min-w-48 flex-1">{checksNoticeText(pr.number, notice)}</span>
      <div className="ml-auto flex items-center gap-1">
        {failed && folder && (
          <Button size="xs" variant="outline" disabled={fixing} onClick={() => fix(chat.id, folder, pr.number)}>
            Fix it
          </Button>
        )}
        <Button size="xs" variant="outline" onClick={() => reportErrors(api.window.openLink(notice.link))}>
          {failed ? 'Open the run' : `Open #${pr.number}`}
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="Close"
          title="Close"
          onClick={() => reportErrors(api.chats.checksNotice(chat.id, 'dismissed'))}
        >
          <XIcon />
        </Button>
      </div>
    </div>
  )
}
