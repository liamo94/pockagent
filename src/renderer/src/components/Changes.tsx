import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { toast } from 'sonner'
import {
  ArrowUpIcon,
  ChevronRightIcon,
  FileDiffIcon,
  GitCommitHorizontalIcon,
  GitPullRequestIcon,
  MessageSquarePlusIcon,
  Undo2Icon,
  XIcon,
} from 'lucide-react'
import { indentOf, TAB_SIZE } from '@shared/code-lines'
import { diffLines, reviewMessage, type DiffLine, type ReviewComment } from '@shared/review-comments'
import type { ChangesPart, FileChange, RepoState, ToolPart, UndoPlan } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { api, reportErrors } from '@/lib/api'
import { useStore } from '@/lib/store'
import { committedReply } from '@shared/git'
import { byPockagent } from '@shared/message-parts'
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
  const [reviewing, setReviewing] = useState(false)
  // The agent fixing a rebase's conflicts (15.9): its changes went into the rebased commits, so
  // there's nothing to commit, and Undo would put the conflict markers back.
  const rebased = useStore((s) => {
    const messages = s.messages[chatId] ?? []
    const reply = messages.find((m) => m.id === messageId)
    return byPockagent(messages.find((m) => m.id === reply?.parentId))
  })
  // Its chat's own worktree removed since (or the folder gone): nothing left to undo or commit, but
  // a worktree's changes can still be reviewed, from the repo it shared.
  const [gone, setGone] = useState<'worktree' | 'folder' | null>(null)
  useEffect(() => {
    if (live || part.undone) return
    let current = true
    api.changes
      .gone(chatId, messageId)
      .then((where) => current && setGone(where))
      .catch(() => {})
    return () => {
      current = false
    }
  }, [chatId, messageId, live, part.undone])
  const count = `${part.files.length} ${part.files.length === 1 ? 'file' : 'files'}`
  // The agent committed the reply's files itself (Fix it's reply, say): asked once it's shown, so
  // the row doesn't change under the git panel after you commit from it. Only the chat's newest row
  // for its folder asks, as each asking runs git five times or so (review of #629).
  const [committed, setCommitted] = useState<ReturnType<typeof committedReply>>(null)
  const isGit = part.snapshot.kind === 'git'
  const newest = useStore(
    (s) =>
      (s.messages[chatId] ?? []).findLast((m) =>
        m.parts.some((p) => p.type === 'changes' && p.snapshot.root === part.snapshot.root),
      )?.id === messageId,
  )
  useEffect(() => {
    if (live || part.undone || rebased || !isGit || !newest) return
    let current = true
    api.changes
      .repo(chatId, messageId)
      .then((state) => current && setCommitted(committedReply(state)))
      .catch(() => {})
    return () => {
      current = false
    }
  }, [chatId, messageId, live, part.undone, rebased, isGit, newest])
  const label = part.undone
    ? `Changed ${count}, undone`
    : gone === 'worktree'
      ? `Changed ${count}, in a worktree since removed`
      : gone === 'folder'
        ? `Changed ${count}, in a folder that’s gone`
        : `Changed ${count}`
  // Busy, for ⌘K's and /undo's requests: set before the state is, so a second can't start one.
  const working = useRef(false)
  const undo = (plan: UndoPlan | null): void => {
    working.current = true
    setBusy(true)
    reportErrors(
      (async () => {
        // Later replies' changes going too, or files you changed since: it says so first.
        const known = plan ?? (await api.changes.plan(chatId, messageId))
        if (!plan && (known.later.length > 0 || known.yours.length > 0)) return setAsking(known)
        setAsking(null)
        await api.changes.undo(chatId, messageId)
      })().finally(() => {
        working.current = false
        setBusy(false)
      }),
    )
  }
  // ⌘K's Review changes and Undo changes (/diff, /undo), once this reply is on screen. What would
  // hide the row's own button says why instead.
  const request = useStore((s) => (s.changesRequest?.messageId === messageId ? s.changesRequest.action : null))
  useEffect(() => {
    if (!request || live) return
    useStore.getState().requestChanges(null)
    if (part.undone) return void toast('These changes are undone already.')
    if (working.current) return
    working.current = true
    /** Whether to undo, once it's checked; why not otherwise. */
    const check = async (): Promise<boolean> => {
      const where = await api.changes.gone(chatId, messageId)
      const why =
        where === 'folder'
          ? 'The folder these changes were in is gone.'
          : request === 'review'
            ? null
            : where === 'worktree'
              ? 'The worktree these changes were in has been removed.'
              : rebased
                ? 'These changes went into the rebased commits, so there’s nothing to undo.'
                : isGit && committedReply(await api.changes.repo(chatId, messageId))
                  ? 'These changes are committed, so Undo would leave the commit. Use git to take it back.'
                  : null
      if (why) toast(why)
      else if (request === 'review') setReviewing(true)
      return !why && request === 'undo'
    }
    reportErrors(
      check()
        .finally(() => (working.current = false))
        .then((go) => go && undo(null)),
    )
    // Once per request: what it reads is as it is when the request comes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request, live])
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
          <span className="truncate">{label}</span>
        </button>
        {!part.undone && !live && gone !== 'folder' && (
          <Button
            size="md"
            variant="ghost"
            className="ml-auto h-control-xs shrink-0 gap-1 px-1.5"
            aria-expanded={reviewing}
            title="Every file’s changes in one view, where a comment on a line goes back to it"
            onClick={() => setReviewing(!reviewing)}
          >
            <MessageSquarePlusIcon className="size-3.5" />
            Review
          </Button>
        )}
        {!part.undone && !live && !gone && !rebased && isGit && (!committed || committed.next) && (
          <Button
            size="md"
            variant="ghost"
            className="h-control-xs shrink-0 gap-1 px-1.5"
            aria-expanded={committing}
            aria-label={
              committed?.next === 'push'
                ? 'Push or open a pull request'
                : committed?.next === 'pull-request'
                  ? 'Open a pull request'
                  : 'Commit, push or open a pull request'
            }
            title={
              committed
                ? 'These files are committed: push them or open a pull request'
                : 'Commit these files, then push them or open a pull request'
            }
            onClick={() => setCommitting(!committing)}
          >
            {committed?.next === 'push' ? (
              <ArrowUpIcon className="size-3.5" />
            ) : committed?.next === 'pull-request' ? (
              <GitPullRequestIcon className="size-3.5" />
            ) : (
              <GitCommitHorizontalIcon className="size-3.5" />
            )}
            {committed?.next === 'push' ? 'Push' : committed?.next === 'pull-request' ? 'Pull request' : 'Commit'}
          </Button>
        )}
        {/* Committed already, Undo would leave the commit and show the files put back as a new
            change (ROADMAP: Undo after a commit). */}
        {!part.undone && !live && !gone && !rebased && !committed && (
          <Button
            size="md"
            variant="ghost"
            className="h-control-xs shrink-0 gap-1 px-1.5"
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
      {reviewing && (
        <ReviewPanel chatId={chatId} messageId={messageId} part={part} onDone={() => setReviewing(false)} />
      )}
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
              gone={
                !!gone ||
                file.status === 'deleted' ||
                (file.status === 'added' && !!part.undone?.files.includes(file.path))
              }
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
  const refresh = (): Promise<RepoState | null> =>
    api.changes.repo(chatId, messageId).then((state) => {
      setRepo(state)
      return state
    })
  useEffect(() => {
    // A message is written only when there's something to commit: it costs a small model's call.
    void refresh().then((state) => {
      if (!state?.uncommitted.length) return setWriting(false)
      api.changes
        .commitMessage(chatId, messageId)
        .then((text) => setMessage((now) => now || text))
        .catch(() => {})
        .finally(() => setWriting(false))
    })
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
        {repo.remote && repo.branch && !onBase && (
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
        {repo.remote && repo.branch && (
          <Button
            size="sm"
            variant="outline"
            disabled={!!doing || toCommit > 0 || (onBase && !repo.ahead)}
            title={
              onBase
                ? `Move ${repo.base}’s new commits to a branch of their own, push it and open a pull request into ${repo.base}`
                : `Push ${repo.branch} and open a pull request into ${repo.base}, titled from the commit message`
            }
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
          pockagent doesn’t push {repo.base} itself. A pull request moves {repo.base}’s commits that {repo.remote}{' '}
          doesn’t have to a branch of their own, and the folder goes on there.
        </p>
      )}
    </div>
  )
}

/**
 * The whole reply's changes in one view, file after file, where a comment on any line joins your
 * message to it: "Add 2 comments to your message" puts them in the composer, each saying where it is,
 * to send as they are or with more.
 */
function ReviewPanel({
  chatId,
  messageId,
  part,
  onDone,
}: {
  chatId: string
  messageId: string
  part: ChangesPart
  onDone: () => void
}) {
  const [diffs, setDiffs] = useState<{ file: string; lines: DiffLine[] }[] | null>(null)
  const [comments, setComments] = useState<ReviewComment[]>([])
  const [writing, setWriting] = useState<{ file: string; at: number } | null>(null)
  const [draft, setDraft] = useState('')
  useEffect(() => {
    const files = part.files.map((f) => f.path)
    reportErrors(
      Promise.all(
        files.map((file) =>
          api.changes
            .diff(chatId, messageId, file)
            .then((diff) => ({ file, lines: diffLines(diff) }))
            .catch(() => ({ file, lines: [] })),
        ),
      ).then(setDiffs),
    )
  }, [chatId, messageId, part.files])
  const save = (file: string, line: DiffLine): void => {
    if (draft.trim()) setComments((now) => [...now, { file, line, text: draft.trim() }])
    setWriting(null)
    setDraft('')
  }
  const send = (): void => {
    const text = reviewMessage(comments)
    useStore
      .getState()
      .updateDraft(chatId, (d) => ({ ...d, text: d.text.trim() ? `${d.text.trim()}\n\n${text}` : text }))
    useStore.getState().focusComposer()
    onDone()
  }
  if (!diffs) return <p className="border-t px-2.5 py-2 text-muted-foreground">Reading its changes…</p>
  return (
    <div className="border-t" role="region" aria-label="Review its changes">
      <div className="max-h-[32rem] divide-y overflow-auto">
        {diffs.map(({ file, lines }) => (
          <div key={file}>
            <div className="sticky top-0 z-10 bg-card px-2.5 py-1 font-mono text-xs">{file}</div>
            <div className="font-mono text-2xs leading-snug">
              {lines.map((line, i) => {
                const here = comments.filter((c) => c.file === file && c.line === line)
                const open = writing?.file === file && writing.at === i
                return (
                  <div key={i}>
                    <div
                      className={cn(
                        'group/line flex items-start',
                        line.kind === 'added' && 'bg-success/10 text-success',
                        line.kind === 'removed' && 'bg-destructive/10 text-destructive',
                        line.kind === 'hunk' && 'text-muted-foreground',
                      )}
                    >
                      <span className="w-8 shrink-0 pr-1 text-right text-muted-foreground/70 select-none">
                        {line.newLine ?? line.oldLine ?? ''}
                      </span>
                      {line.kind !== 'hunk' ? (
                        <button
                          type="button"
                          aria-label={`Comment on line ${line.newLine ?? line.oldLine} of ${file}`}
                          className="mr-1 flex size-3.5 shrink-0 items-center justify-center rounded-sm text-muted-foreground opacity-0 group-hover/line:opacity-100 hover:bg-brand hover:text-brand-foreground focus-visible:opacity-100"
                          onClick={() => {
                            setWriting({ file, at: i })
                            setDraft('')
                          }}
                        >
                          +
                        </button>
                      ) : (
                        <span className="mr-1 size-3.5 shrink-0" />
                      )}
                      <span className="selectable min-w-0 flex-1 whitespace-pre-wrap">{line.text || ' '}</span>
                    </div>
                    {here.map((c) => (
                      <div
                        key={comments.indexOf(c)}
                        className="mx-2 my-1 flex items-start gap-1.5 rounded-md border bg-card px-2 py-1 font-sans text-xs text-foreground"
                      >
                        <span className="min-w-0 flex-1 whitespace-pre-wrap">{c.text}</span>
                        <button
                          type="button"
                          aria-label="Remove this comment"
                          className="text-muted-foreground hover:text-foreground"
                          onClick={() => setComments((now) => now.filter((x) => x !== c))}
                        >
                          <XIcon className="size-3" />
                        </button>
                      </div>
                    ))}
                    {open && (
                      <form
                        className="mx-2 my-1 flex gap-1.5 font-sans"
                        onSubmit={(e) => {
                          e.preventDefault()
                          save(file, line)
                        }}
                      >
                        <Input
                          autoFocus
                          value={draft}
                          onChange={(e) => setDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              e.stopPropagation()
                              setWriting(null)
                            }
                          }}
                          placeholder="Your comment on this line"
                          aria-label="Your comment on this line"
                          className="h-control-sm text-xs"
                        />
                        <Button type="submit" size="sm" variant="outline" disabled={!draft.trim()}>
                          Add
                        </Button>
                      </form>
                    )}
                  </div>
                )
              })}
              {lines.length === 0 && <p className="px-2.5 py-1 font-sans text-muted-foreground">No diff to show.</p>}
            </div>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-1.5 border-t px-2.5 py-2">
        <Button size="sm" disabled={comments.length === 0} onClick={send}>
          {comments.length === 0
            ? 'Comment on a line with +'
            : `Add ${comments.length} ${comments.length === 1 ? 'comment' : 'comments'} to your message`}
        </Button>
        <Button size="sm" variant="ghost" onClick={onDone}>
          Close
        </Button>
      </div>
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

/**
 * A unified diff, its added and removed lines coloured. Long lines wrap, as code blocks can: a
 * wrapped line carries on past its marker and indent (`.code-wrap` in styles.css), so it reads as
 * one line.
 */
export function Diff({ text }: { text: string }) {
  const lines = text
    .split('\n')
    .filter((line) => !/^(diff --git|index |--- |\+\+\+ |new file mode|deleted file mode)/.test(line))
  return (
    <pre
      className="selectable code-wrap max-h-80 overflow-y-auto px-3 py-1.5 font-mono text-2xs leading-snug"
      style={{ tabSize: TAB_SIZE }}
    >
      {lines.map((line, i) => (
        <div
          key={i}
          // The marker counts as a column, so tabs after it reach the same stops they're drawn at.
          style={{ '--indent': indentOf(line.replace(/^[+-]/, ' ')) } as CSSProperties}
          className={cn(
            'code-line',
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
