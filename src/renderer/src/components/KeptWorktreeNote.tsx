import { useState } from 'react'
import { GitBranchIcon } from 'lucide-react'
import { toast } from 'sonner'
import { keptLines, whatGoes } from '@shared/settled'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { useCurrentChat } from '@/lib/store'

/**
 * A done chat whose own worktree stayed (15.3): marking it done removes it only when nothing in it
 * is only there, so this says what kept it ("Kept: 2 changed files") and offers Remove, which says
 * first what would go and what stays.
 */
export function KeptWorktreeNote() {
  const chat = useCurrentChat()
  const [asking, setAsking] = useState<string | null>(null)
  const tree = chat?.worktree
  if (!chat?.archivedAt || !tree || tree === 'new' || tree.removedAt || !tree.kept?.length) return null
  const { goes, stays } = whatGoes(tree.kept)

  const remove = (): void => {
    setAsking(null)
    api.chats.removeKeptWorktree(chat.id).then(
      () => toast(`Removed its worktree`, { description: `${tree.branch} stays, with every commit on it.` }),
      (error: Error) => toast.error(error.message),
    )
  }

  return (
    <div className="mx-auto mb-2 flex max-w-reading flex-wrap items-center gap-x-2 gap-y-1.5 rounded-lg border border-border bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
      <GitBranchIcon className="size-3.5 shrink-0" />
      {asking === chat.id ? (
        <>
          <span className="min-w-48 flex-1">
            Remove it?{goes && ` Goes: ${goes}.`} Stays: {tree.branch}
            {stays && `, ${stays}`}.
          </span>
          <div className="ml-auto flex items-center gap-2">
            <Button size="xs" variant="outline" onClick={() => setAsking(null)}>
              Cancel
            </Button>
            <Button size="xs" variant="destructive" onClick={remove}>
              Remove
            </Button>
          </div>
        </>
      ) : (
        <>
          <span className="min-w-48 flex-1">
            Its worktree on {tree.branch} stayed. Kept: {keptLines({ kept: tree.kept })}.
          </span>
          <Button size="xs" variant="outline" className="ml-auto" onClick={() => setAsking(chat.id)}>
            Remove…
          </Button>
        </>
      )}
    </div>
  )
}
