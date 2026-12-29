import { GitMergeIcon } from 'lucide-react'
import { watchedPr } from '@shared/worktrees'
import { Button } from '@/components/ui/button'
import { api, reportErrors } from '@/lib/api'
import { useCurrentChat, useStore } from '@/lib/store'

/**
 * Merged, so mark it done? (15.3b) Once a chat's branch's pull request has merged with everything on
 * the branch in it, a quiet line above the composer asks. It never marks the chat done itself; Not
 * now stops it asking for that pull request.
 */
export function MergedNote() {
  const chat = useCurrentChat()
  const tidies = useStore((s) => s.settings?.tidyWorktrees ?? true)
  const archiveChats = useStore((s) => s.archiveChats)
  const tree = chat?.worktree
  const pr = watchedPr(tree)
  if (!chat || chat.archivedAt || !pr?.merged || pr.notNow) return null
  // A worktree already removed (from Worktrees…) has nothing to go when it's done.
  const removed = tree && tree !== 'new' && !!tree.removedAt
  return (
    <div className="mx-auto mb-2 flex max-w-reading flex-wrap items-center gap-x-2 gap-y-1.5 rounded-lg border border-border bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
      <GitMergeIcon className="size-3.5 shrink-0 text-violet-600 dark:text-violet-400" />
      <span className="min-w-48 flex-1">
        #{pr.number} merged. Mark done?{goesToo(tidies && !removed)}
      </span>
      <div className="ml-auto flex items-center gap-2">
        <Button size="xs" variant="outline" onClick={() => reportErrors(api.chats.notNowMerged(chat.id))}>
          Not now
        </Button>
        <Button size="xs" variant="outline" onClick={() => archiveChats([chat], true)}>
          Mark done
        </Button>
      </div>
    </div>
  )
}

/** Tidy keeps a worktree with something only there, so this doesn't promise more. */
const goesToo = (on: boolean): string => (on ? ' Its worktree and branch go too, unless something is only there.' : '')
