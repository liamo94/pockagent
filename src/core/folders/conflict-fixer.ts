import { join, resolve } from 'node:path'
import type { ConflictReport, UpdateResult } from '@shared/git'
import { byPockagent, messageText } from '@shared/message-parts'
import { costOf } from '@shared/pricing'
import type { AppEvent, AttachmentInput, Chat, Message } from '@shared/types'
import { editsOnlyAllows } from '../ai/harness/work'
import type { ReplyEnded as Ended } from '../chats/chat-runner'
import { filesFolder, inOwnWorktree } from '@shared/worktrees'
import type { Rebasing } from '../settings/app-state'
import type { ChatStore } from '../storage/chat-store'
import {
  conflictMessage,
  conflictStory,
  fixConflicts,
  QUIET_GIT,
  type FixOutcome,
  type RoundReply,
} from './fix-conflicts'
import { stoppedAt } from './rebase-conflicts'
import { underWay } from './update-branch'
import { runGit } from './run-git'

/** How long one round's reply may take before it's stopped and the fix with it. */
export const ROUND_TIMEOUT_MS = 15 * 60_000

export interface FixerDeps {
  store: Pick<ChatStore, 'getChat' | 'listChats' | 'listMessages' | 'updateMessage'>
  /** ChatService.send, with what 15.9 adds. */
  send(
    chatId: string,
    text: string,
    attachments: AttachmentInput[],
    options: { editsOnly: { files: string[] }; pass: string; by: 'pockagent'; whenEnded: (ended: Ended) => void },
  ): Promise<void>
  stop(chatId: string): void
  /** A one-use pass through the folder's hold (FolderHolds.letOne). */
  pass(folder: string): string
  emit(event: AppEvent): void
  state: { rebasing(): Rebasing[]; setRebasing(list: Rebasing[]): void }
  /** Whether the repo signs its commits: a rebase that does stops on a signing prompt, so no fix. */
  signs?(folder: string): Promise<boolean>
  timeoutMs?: number
}

/**
 * One fix under way: the chat, the rounds' cost so far, pockagent's last message, for the report,
 * and the rebase it's fixing, which state.json keeps until the update ends.
 */
interface Job {
  chatId: string
  cost: number | null
  lastAsked: string | null
  marker: Rebasing | null
  /** Abort was asked (15.10c): the round running is stopped, and no other starts. */
  aborted?: boolean
}

/** One update's fix (`ConflictFixer.fixWith`): update-branch.ts's `fix`, and the report after. */
export interface Fixing {
  fix: (top: string, base: string) => Promise<FixOutcome>
  /** `putBack`: whether the branch is as it was, for a stopped fix. */
  report: (result: UpdateResult, said: string, putBack: boolean) => Promise<void>
}

/** The line under the fix's reply, from how the update ended. */
function reportOf(result: UpdateResult, said: string, cost: number | null, putBack: boolean): ConflictReport {
  const done = result.state === 'updated' ? result.done : undefined
  // Fixed, but put back when the push failed (a waiting merge's, 15.9b): stopped, all the same.
  const fixed = done?.putBack ? undefined : done?.fixed
  return {
    outcome: fixed ? 'fixed' : 'stopped',
    branch: result.state === 'updated' ? result.done.branch : result.branch,
    base: result.state === 'updated' ? result.done.base : result.base,
    files: fixed?.files ?? [],
    rounds: done?.fixed?.rounds ?? (result.state === 'conflicts' ? (result.rounds ?? 0) : 0),
    said,
    cost,
    ...(!fixed && { putBack }),
    ...(fixed && { pushed: done!.pushed }),
  }
}

/** Tools a conflict fix's reply may use: reading, editing, planning (Claude Code's, then Codex's). */
const FIX_TOOLS = new Set([
  ...['Read', 'Glob', 'Grep', 'LS', 'TodoWrite', 'ToolSearch', 'Edit', 'MultiEdit', 'Write', 'NotebookEdit'],
  // Codex's commands ran only if it knows them to be safe (reading); the rest were refused.
  ...['shell', 'apply_patch', 'update_plan'],
])

/**
 * Why a conflict fix's reply went further than it may (a tool that ran, or an edit to a file not in
 * conflict, gitignored ones too, which the checks after don't see), or null. The harness refuses
 * them; this stops the fix should one have got through (15.9 review).
 */
export function strayedIn(message: Message, files: string[], folder: string): string | null {
  for (const part of message.parts) {
    if (part.type !== 'tool') continue
    if (!FIX_TOOLS.has(part.toolName)) {
      if (part.state === 'done')
        return `The agent used ${part.toolName}, which a conflict fix can’t, so pockagent stopped.`
      continue
    }
    const input = part.input as { file_path?: unknown; notebook_path?: unknown; changes?: { path?: unknown }[] }
    const paths = [input?.file_path, input?.notebook_path, ...(input?.changes?.map((c) => c.path) ?? [])].filter(
      (p): p is string => typeof p === 'string',
    )
    const editing =
      part.toolName === 'apply_patch' || ['Edit', 'MultiEdit', 'Write', 'NotebookEdit'].includes(part.toolName)
    const other = editing && part.state === 'done' && paths.find((p) => !editsOnlyAllows(files, folder, p))
    if (other) return `The agent edited ${other}, which isn’t in conflict, so pockagent stopped.`
  }
  return null
}

/**
 * Conflicts, fixed by the agent (15.9), joined to the chats: which chat fixes a folder's conflicts,
 * its rounds as messages from pockagent (fix-conflicts.ts says what each checks), the report on the
 * last of them, and putting back a rebase pockagent quit in the middle of.
 */
export class ConflictFixer {
  constructor(private readonly deps: FixerDeps) {}

  /**
   * The chat that fixes conflicts in `folder`: the one whose own worktree it is (another chat
   * working on the same branch would find its files rebased under it), working there with Claude
   * Code or Codex, the only models that can edit files. None, and conflicts put everything back.
   */
  async chatFor(folder: string): Promise<Chat | null> {
    if (await this.deps.signs?.(folder).catch(() => true)) return null
    const key = resolve(folder)
    const chats = await this.deps.store.listChats()
    // inOwnWorktree: Claude Code or Codex, working in the folder, in a worktree of its own, made
    // and not removed (one still to make works in the folder it would be made from).
    const own = (c: Chat): boolean =>
      typeof c.worktree === 'object' &&
      c.worktree !== null &&
      !c.worktree.removedAt &&
      filesFolder(c) === c.worktree.path &&
      resolve(c.worktree.path) === key
    return chats.find((c) => !c.temporary && inOwnWorktree(c) && own(c)) ?? null
  }

  /**
   * Update branch's `fix` for `chat` (update-branch.ts): each round a message from pockagent, the
   * first with what each side meant as a page (`about`, the pull request's description, with the
   * base's commits), its reply editing only the files in conflict. `report` puts how the update
   * ended on the chat's line, and only then forgets the rebase it was fixing: until the update has
   * put it back or pushed, a quit leaves it for the next launch to put back (15.9 review).
   */
  fixWith(
    chat: Chat,
    {
      folder,
      branch,
      about,
      link,
      pushes,
    }: { folder: string; branch: string; about?: string; link?: string; pushes?: boolean },
  ): Fixing {
    const job: Job = { chatId: chat.id, cost: 0, lastAsked: null, marker: null }
    const key = resolve(folder)
    this.jobs.set(key, job)
    const forget = (): void => {
      if (this.jobs.get(key) === job) this.jobs.delete(key)
      const marker = job.marker
      if (marker)
        this.deps.state.setRebasing(this.deps.state.rebasing().filter((r) => r !== marker && r.top !== marker.top))
      job.marker = null
    }
    return {
      fix: async (top, base) => {
        const at = await stoppedAt(top)
        job.marker = at && { top, onto: at.onto, origHead: at.origHead, chatId: chat.id }
        if (job.marker) this.deps.state.setRebasing([...this.deps.state.rebasing(), job.marker])
        return fixConflicts(top, {
          ask: async (round) => {
            const text = conflictMessage(round, { branch, base, ...(pushes === false && { pushes }) })
            const page =
              round.round === 1 ? [await this.page(top, { ...round, base, ...(about && { about }) }, link)] : []
            return this.ask(
              job,
              folder,
              text,
              page,
              round.files.map((f) => join(top, f.path)),
            )
          },
        })
      },
      report: async (result, said, putBack) => {
        forget()
        if (!job.lastAsked) return
        const report = reportOf(result, said, job.cost, putBack)
        await this.mark(job.chatId, job.lastAsked, report)
        // Undo can still put it back: its line says so when it does (Review 3).
        if (report.outcome === 'fixed' && result.state === 'updated') {
          this.reported.set(result.done.id, { chatId: job.chatId, messageId: job.lastAsked })
          if (this.reported.size > 20) this.reported.delete(this.reported.keys().next().value!)
        }
      },
    }
  }

  /**
   * An update (`run`: update-branch.ts's updateBranch with this `fix`) whose conflicts go to the
   * chat whose own worktree `folder` is, if there's one, and the report on that chat's line after:
   * Update branch (15.9a) and a waiting merge's update (15.9b) both. `about` (the pull request's
   * description) is asked only when there's a chat to give it to. `said` words how it went. Each
   * update reports its own fix, whatever else runs in the folder meanwhile (15.9 review).
   */
  async updating(
    folder: string,
    {
      branch,
      about,
      link,
      said,
      pushes,
    }: {
      branch: string
      about?: () => Promise<string | null>
      link?: string
      said: (result: UpdateResult) => string
      /** False for Pull's rebase (15.10c): the agent isn't told it'll be pushed. */
      pushes?: boolean
    },
    run: (fix?: (top: string, base: string) => Promise<FixOutcome>) => Promise<UpdateResult>,
  ): Promise<UpdateResult> {
    const chat = await this.chatFor(folder)
    if (!chat) return run()
    const described = await about?.().catch(() => null)
    const fixing = this.fixWith(chat, {
      folder,
      branch,
      ...(described && { about: described }),
      ...(link && { link }),
      ...(pushes === false && { pushes }),
    })
    const going = (async () => {
      let result: UpdateResult
      try {
        result = await run(fixing.fix)
      } catch (error) {
        // After the agent's rounds, the chat says it stopped too, and whether the branch is back.
        const why = (error as Error).message
        const back = (error as { putBack?: boolean }).putBack ?? !(await underWay(folder).catch(() => 'yes'))
        await fixing
          .report({ state: 'conflicts', branch, base: '', files: [], stopped: why }, why, back)
          .catch(() => {})
        throw error
      }
      await fixing.report(result, said(result), true).catch(() => {})
      return result
    })()
    this.running.add(going)
    return going.finally(() => this.running.delete(going))
  }

  /** Fixed updates' reports, by the update's id, for Undo to mark (Review 3). */
  private readonly reported = new Map<string, { chatId: string; messageId: string }>()

  /** Undo put update `id` back: the line under its fix says so, if a fix made it. */
  async undone(id: string): Promise<void> {
    const at = this.reported.get(id)
    if (!at) return
    this.reported.delete(id)
    const message = (await this.deps.store.listMessages(at.chatId)).find((m) => m.id === at.messageId)
    const report = message?.parts.find((p) => p.type === 'text' && p.by === 'pockagent' && p.report)
    if (!report || report.type !== 'text' || !report.report) return
    await this.mark(at.chatId, at.messageId, { ...report.report, undone: true })
  }

  /** Updates with a fix under way: quitting waits for them to put back or push (15.9 review). */
  private readonly running = new Set<Promise<unknown>>()

  /** The fix under way in each folder, for Abort. */
  private readonly jobs = new Map<string, Job>()

  /**
   * Abort (15.10c): stops the agent fixing the conflicts in `folder`, so the fix stops and the
   * rebase is put back (`rebase --abort`). False when no fix is under way there.
   */
  abort(folder: string): boolean {
    const job = this.jobs.get(resolve(folder))
    if (!job || job.aborted) return false
    job.aborted = true
    this.deps.stop(job.chatId)
    return true
  }

  /** Resolves once no update with a fix is running. */
  async idle(): Promise<void> {
    while (this.running.size) await Promise.allSettled([...this.running])
  }

  /** The first round's page: what changed on the base, and the pull request's description. */
  private async page(top: string, story: Parameters<typeof conflictStory>[1], link?: string): Promise<AttachmentInput> {
    const markdown = await conflictStory(top, story)
    const title = `What changed on ${story.base}`
    return {
      kind: 'page',
      name: title,
      mediaType: 'text/markdown',
      data: new TextEncoder().encode(markdown),
      page: { url: link ?? `git:${story.base}`, title, words: markdown.split(/\s+/).filter(Boolean).length },
    }
  }

  /** Sends one round's message and waits for its reply to end, stopping it past the time allowed. */
  private async ask(
    job: Job,
    folder: string,
    text: string,
    page: AttachmentInput[],
    files: string[],
  ): Promise<RoundReply> {
    const aborted: RoundReply = { status: 'stopped', text: '', why: 'You aborted it.' }
    if (job.aborted) return aborted
    let timedOut = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const ended = await new Promise<Ended>((done, fail) => {
      this.deps
        .send(job.chatId, text, page, {
          editsOnly: { files },
          pass: this.deps.pass(folder),
          by: 'pockagent',
          whenEnded: done,
        })
        .then(() => {
          timer = setTimeout(() => {
            timedOut = true
            this.deps.stop(job.chatId)
          }, this.deps.timeoutMs ?? ROUND_TIMEOUT_MS)
        }, fail)
    }).finally(() => clearTimeout(timer))
    if (!ended) return { status: 'failed', text: '', error: 'it didn’t start' }
    job.lastAsked = ended.message.parentId
    const cost = ended.message.usage && costOf(ended.message.usage)
    job.cost = job.cost === null || cost === null || cost === undefined ? null : job.cost + cost
    if (job.aborted) return aborted
    if (timedOut) {
      const minutes = Math.round((this.deps.timeoutMs ?? ROUND_TIMEOUT_MS) / 60_000)
      return {
        status: 'stopped',
        text: '',
        why: `The reply took more than ${minutes} minutes, so pockagent stopped it.`,
      }
    }
    // Belt and braces (15.9 review): what the harness let through, a tool or a file it shouldn't.
    const strayed = strayedIn(ended.message, files, folder)
    if (strayed) return { status: 'stopped', text: messageText(ended.message), why: strayed }
    return {
      status: ended.status === 'error' ? 'failed' : ended.status,
      text: messageText(ended.message),
      ...(ended.message.error && { error: ended.message.error }),
    }
  }

  /** Puts `report` on pockagent's message `messageId`, and tells the window. */
  private async mark(chatId: string, messageId: string, report: ConflictReport): Promise<void> {
    const message = (await this.deps.store.listMessages(chatId)).find((m) => m.id === messageId)
    if (!byPockagent(message)) return
    const parts = message!.parts.map((p) => (p.type === 'text' && p.by === 'pockagent' ? { ...p, report } : p))
    this.deps.emit({ type: 'message-updated', message: await this.deps.store.updateMessage(messageId, { parts }) })
  }

  /**
   * At launch: a rebase pockagent was fixing when it quit is put back (`rebase --abort`), if it's
   * still the one it left; one you've finished or aborted since is left alone. Its chat's last
   * message from pockagent says so.
   */
  async recover(): Promise<void> {
    const left = this.deps.state.rebasing()
    if (!left.length) return
    this.deps.state.setRebasing([])
    for (const r of left) {
      const at = await stoppedAt(r.top).catch(() => null)
      if (!at || at.onto !== r.onto || at.origHead !== r.origHead) continue
      const aborted = await runGit(r.top, [...QUIET_GIT, 'rebase', '--abort']).then(
        () => true,
        () => false,
      )
      const messages = await this.deps.store.listMessages(r.chatId).catch(() => [])
      const last = messages.findLast((m) => byPockagent(m))
      const branch = (await runGit(r.top, ['branch', '--show-current']).catch(() => '')) || 'the branch'
      if (last)
        await this.mark(r.chatId, last.id, {
          outcome: 'stopped',
          branch,
          base: '',
          files: [],
          rounds: 0,
          said: aborted
            ? `pockagent quit while the agent was fixing conflicts, so ${branch} was put back as it was.`
            : `pockagent quit while the agent was fixing conflicts, and couldn’t put ${branch} back: run git rebase --abort in ${r.top}.`,
          cost: null,
          putBack: aborted,
        }).catch(() => {})
    }
  }
}
