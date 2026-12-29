import { useState } from 'react'
import { UsersIcon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { isBusy } from '@shared/chat-status'
import { folderName } from '@shared/folders'
import { busyAlongside } from '@shared/worktrees'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { useGit } from '@/lib/git'
import { useCurrentChat, useStore } from '@/lib/store'

/**
 * Two chats in one folder (15.1c): while another chat's Claude Code or Codex is replying in the
 * folder this one works in, neither in a worktree of its own, a note above the composer says so and
 * offers this chat its own worktree, from its next reply. What either changed so far stays in the
 * folder: its changes can't be told apart by chat, so carrying them over would take the other's
 * half-done edits too. Only in a git repo, where a worktree can be made.
 */
export function AlongsideNote() {
  const chat = useCurrentChat()
  const chats = useStore((s) => s.chats)
  const statuses = useStore((s) => s.statuses)
  const openChat = useStore((s) => s.openChat)
  const inGit = useGit((s) => !!chat?.folder && s.folder === chat.folder && !!s.status)
  const [dismissed, setDismissed] = useState<Record<string, string>>({})
  const other = chat ? busyAlongside(chat, chats, (id) => isBusy(statuses[id])) : null
  if (!chat || !other || !inGit || dismissed[chat.id] === other.id) return null

  const ownWorktree = (): void => {
    api.chats.setOwnWorktree(chat.id, true).then(
      () =>
        toast('From its next reply, this chat works on a branch of its own', {
          description: `What’s changed in ${folderName(chat.folder!)} so far stays there.`,
        }),
      (error: Error) => toast.error(error.message),
    )
  }

  return (
    <div className="mx-auto mb-2 flex max-w-reading flex-wrap items-center gap-x-2 gap-y-1.5 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-1.5 text-xs text-amber-800 dark:text-amber-300">
      <UsersIcon className="size-3.5 shrink-0" />
      <span className="min-w-48 flex-1">
        Another chat is working in {folderName(other.folder!)}: “{other.title}”. Its edits and this chat’s land in the
        same files.
      </span>
      <div className="ml-auto flex items-center gap-2">
        <Button size="xs" variant="outline" onClick={() => void openChat(other.id)}>
          Open it
        </Button>
        <Button size="xs" variant="outline" onClick={ownWorktree}>
          Give this one its own worktree
        </Button>
        <button
          type="button"
          aria-label="Dismiss"
          title="Dismiss"
          className="rounded-full p-1 hover:bg-amber-500/10"
          onClick={() => setDismissed({ ...dismissed, [chat.id]: other.id })}
        >
          <XIcon className="size-3" />
        </button>
      </div>
    </div>
  )
}
