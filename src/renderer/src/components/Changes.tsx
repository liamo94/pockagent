import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { ChevronRightIcon, FileDiffIcon, GitCommitHorizontalIcon, Undo2Icon } from 'lucide-react'
import type { ChangesPart, FileChange, RepoState, ToolPart, UndoPlan } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { api, reportErrors } from '@/lib/api'
import { cn } from '@/lib/utils'

/**
 * What Claude Code or Codex changed in the folder in a reply (9.16): "Changed 3 files", opening to each
 * file's diff (from pockagent's own snapshots) with Open in your editor, and Undo, which puts them
 * back as they were before the reply.
 */
export function ChangesRow({
  chatId,
  messageId,
  part,
  live,
}: {
  chatId: string
  messageId: string
  part: ChangesPart
  live: boolean
}) {
  const [open, setOpen] = useState(false)
  const [asking, setAsking] = useState<UndoPlan | null>(null)
  const [busy, setBusy] = useState(false)
  const [committing, setCommitting] = useState(false)
  const count = `${part.files.length} ${part.files.length === 1 ? 'file' : 'files'}`
  const undo = (plan: UndoPlan | null): void => {
    setBusy(true)
    reportErrors(
      (async () => {
        // Later replies' changes going too, or files you changed since: it says so first.
        const known = plan ?? (await api.changes.plan(chatId, messageId))
        if (!plan && (known.later.length > 0 || known.yours.length > 0)) return setAsking(known)
        setAsking(null)
        await api.changes.undo(chatId, messageId)
      })().finally(() => setBusy(false)),
    )
  }
  return (
    <div className="rounded-lg border text-xs">
      <div className="flex items-center gap-1.5 px-2.5 py-1.5">
        <button
          type="button"
          className="flex min-w-0 items-center gap-1.5 text-left"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <ChevronRightIcon
            className={cn('size-3.5 text-muted-foreground transition-transform', open && 'rotate-90')}
          />
          <FileDiffIcon className="size-3.5 text-muted-foreground" />
          <span>{part.undone ? `Changed ${count}, undone` : `Changed ${count}`}</span>
        </button>
        {!part.undone && !live && part.snapshot.kind === 'git' && (
          <Button
            size="md"
            variant="ghost"
            className="ml-auto h-control-xs gap-1"
            aria-expanded={committing}
            title="Commit these files, then push them or open a pull request"
            onClick={() => setCommitting(!committing)}
          >
            <GitCommitHorizontalIcon className="size-3.5" />
            Commit…
          </Button>
        )}
        {!part.undone && !live && (
          <Button
            size="md"
            variant="ghost"
            className={cn('h-control-xs gap-1', part.snapshot.kind !== 'git' && 'ml-auto')}
            disabled={busy}
            title="Puts these files back as they were before this reply"
            onClick={() => undo(null)}
          >
            <Undo2Icon className="size-3.5" />
            Undo
          </Button>
        )}
      </div>
      {committing && <GitPanel chatId={chatId} messageId={messageId} />}
      {asking && (
        <div className="space-y-1.5 border-t px-2.5 py-2">
          {asking.later.length > 0 && (
            <p>
              Replies after this one changed {[...new Set(asking.later.flatMap((l) => l.files))].join(', ')} too: their
              changes to {asking.later.flatMap((l) => l.files).length === 1 ? 'it' : 'them'} go as well.
            </p>
          )}
          {asking.yours.length > 0 && (
            <p className="text-muted-foreground">Left as it is, as you changed it since: {asking.yours.join(', ')}.</p>
          )}
          <div className="flex gap-1.5">
            <Button size="sm" disabled={busy || asking.restore.length === 0} onClick={() => undo(asking)}>
              Undo {asking.restore.length} {asking.restore.length === 1 ? 'file' : 'files'}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAsking(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {part.undone && (
        <p className="border-t px-2.5 py-1.5 text-muted-foreground">
          Put back as before: {part.undone.files.join(', ') || 'nothing'}.
          {part.undone.kept.length > 0 && ` Left as you changed them: ${part.undone.kept.join(', ')}.`}
        </p>
      )}
      {open && (
        <div className="divide-y border-t">
          {part.partial && (
            <p className="px-2.5 py-1.5 text-muted-foreground">
              Outside git, pockagent sees only what its edits changed, not what its commands did.
            </p>
          )}
          {part.files.map((file) => (
            <FileRow
              key={file.path}
              chatId={chatId}
              messageId={messageId}
              file={file}
              // A file the reply made, undone, isn't there to open.
              gone={file.status === 'deleted' || (file.status === 'added' && !!part.undone?.files.includes(file.path))}
            />
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * Commit, Push and Open a pull request for a reply's changes: a message written from its diff to edit,
 * then each step a click. Only the reply's files are committed; anything else you've changed stays.
 */
function GitPanel({ chatId, messageId }: { chatId: string; messageId: string }) {
  const [repo, setRepo] = useState<RepoState | null>(null)
  const [message, setMessage] = useState('')
  const [writing, setWriting] = useState(true)
  const [doing, setDoing] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const refresh = (): Promise<void> => api.changes.repo(chatId, messageId).then(setRepo)
  useEffect(() => {
    void refresh()
    api.changes
      .commitMessage(chatId, messageId)
      .then((text) => setMessage((now) => now || text))
      .catch(() => {})
      .finally(() => setWriting(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId, messageId])
  const step = (label: string, run: () => Promise<string>): void => {
    setDoing(label)
    run()
      .then((said) => setDone(said))
      .catch((error: Error) => toast.error(error.message))
      .finally(() => {
        setDoing(null)
        void refresh()
      })
  }
  if (!repo) return <p className="border-t px-2.5 py-2 text-muted-foreground">Reading the repo…</p>
  const toCommit = repo.uncommitted.length
  const onBase = repo.branch === repo.base
  return (
    <div className="space-y-2 border-t px-2.5 py-2">
      <p className="text-muted-foreground">
        {repo.branch ? (
          <>
            On <span className="font-mono">{repo.branch}</span>
          </>
        ) : (
          'Not on a branch'
        )}
        {toCommit > 0
          ? ` · ${toCommit} ${toCommit === 1 ? 'file' : 'files'} to commit`
          : ' · its changes are committed'}
        {repo.ahead !== null && repo.ahead > 0 && ` · ${repo.ahead} not pushed`}
      </p>
      {toCommit > 0 && (
        <Textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder={writing ? 'Writing a message…' : 'Commit message'}
          aria-label="Commit message"
          rows={3}
          className="font-mono text-xs"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && e.metaKey && message.trim())
              step('Committing', () =>
                api.changes.commit(chatId, messageId, message).then((sha) => `Committed ${sha}.`),
              )
          }}
        />
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {toCommit > 0 && (
          <Button
            size="sm"
            disabled={!!doing || !message.trim()}
            title="Commit the reply’s files, nothing else (⌘↩)"
            onClick={() =>
              step('Committing', () =>
                api.changes.commit(chatId, messageId, message).then((sha) => `Committed ${sha}.`),
              )
            }
          >
            Commit
          </Button>
        )}
        {repo.remote && repo.branch && (
          <Button
            size="sm"
            variant="outline"
            disabled={!!doing || toCommit > 0 || repo.ahead === 0}
            title={`Push ${repo.branch} to ${repo.remote}`}
            onClick={() => step('Pushing', () => api.changes.push(chatId, messageId).then((to) => `Pushed to ${to}.`))}
          >
            Push
          </Button>
        )}
        {repo.remote && repo.branch && !onBase && (
          <Button
            size="sm"
            variant="outline"
            disabled={!!doing || toCommit > 0}
            title={`Push ${repo.branch} and open a pull request into ${repo.base}, titled from the commit message`}
            onClick={() =>
              step('Opening a pull request', () =>
                api.changes.pullRequest(chatId, messageId, message).then((url) => `Opened ${url}.`),
              )
            }
          >
            Open a pull request
          </Button>
        )}
        <span className="min-w-0 truncate text-muted-foreground" role="status">
          {doing ? `${doing}…` : done}
        </span>
      </div>
      {repo.remote && onBase && (
        <p className="text-muted-foreground">
          A pull request needs a branch: give the chat its own worktree (the mode menu by the hammer).
        </p>
      )}
    </div>
  )
}

const STATUS: Record<FileChange['status'], string> = { added: 'new', modified: '', deleted: 'deleted' }

function FileRow({
  chatId,
  messageId,
  file,
  gone,
}: {
  chatId: string
  messageId: string
  file: FileChange
  gone: boolean
}) {
  const [diff, setDiff] = useState<string | null>(null)
  const show = (): void => {
    if (diff !== null) return setDiff(null)
    reportErrors(api.changes.diff(chatId, messageId, file.path).then(setDiff))
  }
  const openFile = (): void =>
    reportErrors(
      api.changes.open(chatId, messageId, file.path).then((error) => {
        if (error) throw new Error(error)
      }),
    )
  return (
    <div>
      <div className="flex items-center gap-1.5 px-2.5 py-1">
        <button type="button" className="flex min-w-0 items-center gap-1.5 text-left" onClick={show}>
          <ChevronRightIcon
            className={cn('size-3 shrink-0 text-muted-foreground transition-transform', diff !== null && 'rotate-90')}
          />
          <span className="truncate font-mono">{file.path}</span>
        </button>
        {STATUS[file.status] && <span className="text-muted-foreground">{STATUS[file.status]}</span>}
        <span className="ml-auto shrink-0 font-mono">
          <span className="text-success">+{file.added}</span> <span className="text-destructive">−{file.removed}</span>
        </span>
        {!gone && (
          <Button size="md" variant="ghost" className="h-control-xs" onClick={openFile}>
            Open
          </Button>
        )}
      </div>
      {diff !== null && <Diff text={diff} />}
    </div>
  )
}

/** A unified diff, its added and removed lines coloured. */
export function Diff({ text }: { text: string }) {
  const lines = text
    .split('\n')
    .filter((line) => !/^(diff --git|index |--- |\+\+\+ |new file mode|deleted file mode)/.test(line))
  return (
    <pre className="selectable max-h-80 overflow-auto px-3 py-1.5 font-mono text-2xs leading-snug">
      {lines.map((line, i) => (
        <div
          key={i}
          className={cn(
            line.startsWith('+') && 'bg-success/10 text-success',
            line.startsWith('-') && 'bg-destructive/10 text-destructive',
            line.startsWith('@@') && 'text-muted-foreground',
          )}
        >
          {line || ' '}
        </div>
      ))}
    </pre>
  )
}

/** The most lines of a written file shown on its row. */
const WRITE_LINES = 200

/**
 * An edit as it runs (9.16): Claude Code's Edit, MultiEdit and Write calls as the lines they take out
 * and put in, from what it asked for. Null for any other call.
 */
export function editDiff(part: Pick<ToolPart, 'toolName' | 'input'>): string | null {
  const input = (part.input ?? {}) as {
    old_string?: string
    new_string?: string
    content?: string
    edits?: { old_string?: string; new_string?: string }[]
    changes?: { path: string; diff?: string }[]
  }
  const lines = (text: string | undefined, mark: string): string[] =>
    text === undefined || text === '' ? [] : text.split('\n').map((line) => `${mark}${line}`)
  const hunk = (from?: string, to?: string): string[] => ['@@', ...lines(from, '-'), ...lines(to, '+')]
  if (part.toolName === 'Edit') return hunk(input.old_string, input.new_string).join('\n')
  // Codex's edits (9.13) come as each file's diff already.
  if (part.toolName === 'apply_patch' && input.changes?.length) {
    return input.changes.map((c) => `@@ ${c.path}\n${c.diff ?? ''}`).join('\n')
  }
  if (part.toolName === 'MultiEdit')
    return (input.edits ?? []).flatMap((e) => hunk(e.old_string, e.new_string)).join('\n')
  if (part.toolName === 'Write' && input.content !== undefined) {
    const all = lines(input.content, '+')
    const more = all.length - WRITE_LINES
    return [...all.slice(0, WRITE_LINES), ...(more > 0 ? [`@@ ${more} more lines`] : [])].join('\n')
  }
  return null
}
