import { resolve } from 'node:path'
import type { ConflictReport, UpdateResult } from '@shared/git'
import { byPockagent, messageText } from '@shared/message-parts'
import { costOf } from '@shared/pricing'
import type { AppEvent, AttachmentInput, Chat } from '@shared/types'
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
    options: { editsOnly: true; pass: string; by: 'pockagent'; whenEnded: (ended: Ended) => void },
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

/** One fix under way: the chat, the rounds' cost so far, and pockagent's last message, for the report. */
interface Job {
  chatId: string
  cost: number | null
  lastAsked: string | null
}

/**
 * Conflicts, fixed by the agent (15.9), joined to the chats: which chat fixes a folder's conflicts,
 * its rounds as messages from pockagent (fix-conflicts.ts says what each checks), the report on the
 * last of them, and putting back a rebase pockagent quit in the middle of.
 */
export class ConflictFixer {
  private readonly jobs = new Map<string, Job>()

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
   * base's commits), its reply editing only the files in conflict.
   */
  fixWith(
    chat: Chat,
    { folder, branch, about, link }: { folder: string; branch: string; about?: string; link?: string },
  ): (top: string, base: string) => Promise<FixOutcome> {
    return async (top, base) => {
      const at = await stoppedAt(top)
      const job: Job = { chatId: chat.id, cost: 0, lastAsked: null }
      this.jobs.set(folder, job)
      const marker: Rebasing | null = at && { top, onto: at.onto, origHead: at.origHead, chatId: chat.id }
      if (marker) this.deps.state.setRebasing([...this.deps.state.rebasing(), marker])
      try {
        return await fixConflicts(top, {
          ask: async (round) => {
            const text = conflictMessage(round, { branch, base })
            const page =
              round.round === 1 ? [await this.page(top, { ...round, base, ...(about && { about }) }, link)] : []
            return this.ask(job, folder, text, page)
          },
        })
      } finally {
        if (marker) this.deps.state.setRebasing(this.deps.state.rebasing().filter((r) => r !== marker && r.top !== top))
      }
    }
  }

  /**
   * An update (`run`: update-branch.ts's updateBranch with this `fix`) whose conflicts go to the
   * chat whose own worktree `folder` is, if there's one, and the report on that chat's line after:
   * Update branch (15.9a) and a waiting merge's update (15.9b) both. `about` (the pull request's
   * description) is asked only when there's a chat to give it to. `said` words how it went.
   */
  async updating(
    folder: string,
    {
      branch,
      about,
      link,
      said,
    }: {
      branch: string
      about?: () => Promise<string | null>
      link?: string
      said: (result: UpdateResult) => string
    },
    run: (fix?: (top: string, base: string) => Promise<FixOutcome>) => Promise<UpdateResult>,
  ): Promise<UpdateResult> {
    const chat = await this.chatFor(folder)
    if (!chat) return run()
    const described = await about?.().catch(() => null)
    const fix = this.fixWith(chat, { folder, branch, ...(described && { about: described }), ...(link && { link }) })
    let result: UpdateResult
    try {
      result = await run(fix)
    } catch (error) {
      // After the agent's rounds, the chat says it stopped too.
      const why = (error as Error).message
      await this.report(folder, { state: 'conflicts', branch, base: '', files: [], stopped: why }, why).catch(() => {})
      throw error
    }
    await this.report(folder, result, said(result)).catch(() => {})
    return result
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
  private async ask(job: Job, folder: string, text: string, page: AttachmentInput[]): Promise<RoundReply> {
    let timedOut = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const ended = await new Promise<Ended>((done, fail) => {
      this.deps
        .send(job.chatId, text, page, {
          editsOnly: true,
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
    if (timedOut) {
      const minutes = Math.round((this.deps.timeoutMs ?? ROUND_TIMEOUT_MS) / 60_000)
      return {
        status: 'stopped',
        text: '',
        why: `The reply took more than ${minutes} minutes, so pockagent stopped it.`,
      }
    }
    return {
      status: ended.status === 'error' ? 'failed' : ended.status,
      text: messageText(ended.message),
      ...(ended.message.error && { error: ended.message.error }),
    }
  }

  /**
   * After Update branch: the report on pockagent's last message to the agent, for the chat's line.
   * Nothing when no agent was asked (no conflicts, or none it could fix).
   */
  async report(folder: string, result: UpdateResult, said: string): Promise<void> {
    const job = this.jobs.get(folder)
    this.jobs.delete(folder)
    if (!job?.lastAsked) return
    const done = result.state === 'updated' ? result.done : undefined
    // Fixed, but put back when the push failed (a waiting merge's, 15.9b): stopped, all the same.
    const fixed = done?.putBack ? undefined : done?.fixed
    const report: ConflictReport = {
      outcome: fixed ? 'fixed' : 'stopped',
      branch: result.state === 'updated' ? result.done.branch : result.branch,
      base: result.state === 'updated' ? result.done.base : result.base,
      files: fixed?.files ?? [],
      rounds: done?.fixed?.rounds ?? (result.state === 'conflicts' ? (result.rounds ?? 0) : 0),
      said,
      cost: job.cost,
    }
    await this.mark(job.chatId, job.lastAsked, report)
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
        }).catch(() => {})
    }
  }
}
