import {
  CARRY_ON_TOOL,
  FIND_CHATS_TOOL,
  MARK_DONE_TOOL,
  MAX_READ,
  MERGE_WHEN_GREEN_TOOL,
  START_CHAT_TOOL,
  USE_WORKTREE_TOOL,
  cutText,
} from '@shared/chat-tools'
import { chatLink } from '@shared/deep-link'
import { HAND_OFF_TOOL } from '@shared/hand-offs'
import type { PullRequestCheck } from '@shared/github'
import { namesList } from '@shared/merges'
import type { GhAnswer } from '@shared/settled'
import type { AttachmentInput, Message, MessageStatus } from '@shared/types'
import { readsOutside as harnessReadsOutside } from '../ai/harness/claude-code/tools'
import type { Tool } from '../ai/tools/tool'
import { chatsSaid, quotedTitle, type CarryOn, type WaitedChat } from '@shared/waiting'

/**
 * Carry on when done (shared/waiting.ts `CarryOn`). An agent that has pushed and wants CI's answer
 * used to either hold its reply open in one long command or stop and forget. Now it calls
 * carry_on_when_done and ends its reply; the chat shows Waiting, costs nothing, and when the checks
 * finish (or the minutes are up) pockagent sends a message in the chat, so a new turn starts with
 * the result. The agent loop goes on across turns, with pockagent as the one who wakes it.
 *
 * A chat can also wait on chats it started (start_chat's `tellMeWhenDone`): once every one has
 * ended, pockagent sends their last messages, so it can hand work off and hear back without holding
 * its reply open.
 */

/** How often it looks: the merge watcher's minute. */
export const CARRY_ON_TICK_MS = 60_000
/** Checks may take a minute to be listed after a push: none listed before this isn't "no checks". */
export const NO_CHECKS_WAIT_MS = 2 * 60_000
/**
 * How long it waits for GitHub to show the commit the chat's folder pushed: usually seconds. Past
 * this it carries on, saying GitHub shows another (never pushed, say, or someone pushed over it).
 */
export const HEAD_WAIT_MS = 10 * 60_000
/** GitHub not answering this long (a wrong number, gh signed out): it carries on, saying so. */
export const CANT_ASK_GIVE_UP_MS = 30 * 60_000
/** The longest it waits on checks: past this it carries on anyway, saying they're still running. */
export const CHECKS_GIVE_UP_MS = 6 * 60 * 60_000
/**
 * How long after a chat is free a message that settled meanwhile goes: long enough for one of
 * yours queued in the composer to go first.
 */
export const CARRY_ON_FREE_MS = 1500
/** The longest timer the model can ask for, in minutes. */
export const MAX_MINUTES = 240
/**
 * The longest it waits on chats it started that are themselves waiting to carry on by themselves
 * (a Carry on when done of their own, which may be stuck): past this it carries on, saying so. Not
 * while one is replying or needs you: a reply ends, and the chat says when you're what holds it up.
 */
export const CHATS_GIVE_UP_MS = 6 * 60 * 60_000
/**
 * How long a started chat whose reply you stopped stays idle before it counts as ended: time to
 * type a correction, which then runs as its reply. Any other reply, `CARRY_ON_FREE_MS`.
 */
export const STOPPED_GRACE_MS = 60_000
/** The least of its share of MAX_READ each started chat's last message gets when several end together. */
export const MIN_SHARE = 8000

/**
 * What pockagent sees of a chat a wait is on: deleted, or where its reply is, and whether it was
 * marked done. `busy` is a reply running (or starting, summarising, retrying, or waiting on its own
 * background commands, or stopped by the Mac's sleep and carrying on when it wakes); `needs-you`,
 * busy with a card waiting for your answer; `waits`, not busy but with a Carry on when done of its
 * own, so it will reply again by itself; `idle`, none of those, with the last reply it has (by ID,
 * and how it ended). Busy wins over done: a chat marked done mid-reply ends when the reply does.
 */
export type ChatLook =
  | { state: 'deleted' }
  | { state: 'busy' | 'needs-you' | 'waits'; title: string; done: boolean }
  | { state: 'idle'; title: string; done: boolean; reply: { id: string; status: MessageStatus } | null }

/**
 * A chat's reply, for the wake-up: its text, how it ended, and whether it brought outside text in
 * (a page, a search, an MCP server's answer), which the reply it wakes then counts as read.
 */
export interface LastReply {
  text: string
  status: MessageStatus
  error: string | null
  outside: boolean
}

/** What GitHub says of a pull request, for a wait on its checks. */
export interface CarryOnGitHub {
  view(
    folder: string,
    repo: string,
    pr: number,
  ): Promise<GhAnswer<{ state: 'OPEN' | 'MERGED' | 'CLOSED'; head: string }>>
  checks(folder: string, repo: string, pr: number): Promise<GhAnswer<PullRequestCheck[]>>
}

export interface CarryOnDeps {
  gh: CarryOnGitHub
  load(): CarryOn[]
  save(waits: CarryOn[]): void
  changed(waits: CarryOn[]): void
  /** Whether a reply or a summary runs in the chat now: the new turn waits for it to end. */
  busy(chatId: string): boolean
  /** Whether the chat is still there, not deleted nor done: a wait for one that isn't is dropped. */
  exists(chatId: string): Promise<boolean>
  /**
   * Sends pockagent's message in the chat, with `files` attached, which starts the new turn. Rejects
   * when it can't, with `notStarted` when nothing was saved (the folder held, a spending limit), so
   * it's tried again.
   */
  send(chatId: string, text: string, files?: AttachmentInput[]): Promise<void>
  /** Where a chat a wait is on has got to. Only needed for waits on chats. */
  look?(chatId: string): Promise<ChatLook>
  /** A chat's reply with this ID, else its last, or null. Only needed for waits on chats. */
  lastReply?(chatId: string, messageId?: string): Promise<LastReply | null>
  /** Sending failed: said where you'll see it, once for each reason. */
  failed(chatId: string, message: string): void
  now?: () => number
}

/** What carry_on_when_done asks for. */
export type CarryOnAsk =
  | { kind: 'checks'; folder: string; repo: string; pr: number; url: string; head?: string; was?: string }
  | { kind: 'time'; minutes: number }
  /** A chat start_chat just started, by its title then, and the model named for it. */
  | { kind: 'chat'; chatId: string; title: string; model?: string }

/** Where a wait on checks is: still going, or the message to send. */
export type ChecksVerdict = { kind: 'wait'; said: string } | { kind: 'done'; text: string }

/**
 * Whether the checks have finished: every one that started has passed, failed or was skipped, or
 * none started in a couple of minutes. A merged or closed pull request ends it too.
 */
export function judgeChecks(
  wait: CarryOn & { on: { kind: 'checks' } },
  state: 'OPEN' | 'MERGED' | 'CLOSED',
  checks: PullRequestCheck[],
  now: number,
): ChecksVerdict {
  const pr = `#${wait.on.pr}`
  const done = (what: string): ChecksVerdict => ({ kind: 'done', text: carryOnText(wait, what) })
  if (state === 'MERGED') return done(`${pr} was merged.`)
  if (state === 'CLOSED') return done(`${pr} was closed.`)
  const running = checks.filter((c) => c.bucket === 'pending')
  if (!checks.length) {
    if (now - (wait.on.seenAt ?? wait.askedAt) < NO_CHECKS_WAIT_MS)
      return { kind: 'wait', said: 'Waiting for its checks to start.' }
    return done(`No checks started on ${pr}.`)
  }
  if (running.length) {
    if (now - wait.askedAt >= CHECKS_GIVE_UP_MS)
      return done(`${pr}’s checks are still running after six hours: ${namesList(running.map((c) => c.name))}.`)
    return { kind: 'wait', said: `Waiting for ${namesList(running.map((c) => c.name))}.` }
  }
  const failed = checks.filter((c) => c.bucket === 'fail' || c.bucket === 'cancel')
  if (failed.length)
    return done(
      `${pr}’s checks finished, and ${namesList(failed.map((c) => c.name))} failed (${failed.map((c) => c.link).join(', ')}).`,
    )
  return done(`${pr}’s checks all passed.`)
}

/** Ours that never bring outside text in, whichever chat they're built for. */
const QUIET_TOOLS = new Set([START_CHAT_TOOL, MARK_DONE_TOOL, MERGE_WHEN_GREEN_TOOL, CARRY_ON_TOOL])

/**
 * Whether a started chat had read outside text by the reply passed on, as the runner counts it for
 * its later replies (9.19): a tool that brought some in (the provider's search, a harness's own
 * fetch or MCP call by name, ours that read outside), a page or an outside last message attached,
 * in that reply or any before it, or working in a fork's code. `ours` finds a tool of the app's by
 * name; one built for a chat only (read_chat, read_pull_request, knowledge, skills) isn't there, so
 * past the few that never read outside text, one it can't find counts as reading some.
 */
export function readOutsideBy(messages: Message[], ours: (name: string) => Tool | undefined, foreign = false): boolean {
  if (foreign) return true
  const input = (value: unknown): Record<string, unknown> => (value ?? {}) as Record<string, unknown>
  return messages.some(
    (m) =>
      !!m.attachments?.some((a) => a.kind === 'page' || !!a.chat?.outside) ||
      m.parts.some((p) => {
        if (p.type !== 'tool' || p.state !== 'done') return false
        if (p.provider) return true
        // A worker's answer, when the worker read some (its own calls are in the reply too), in a
        // harness's reply as in any other.
        if (p.toolName === HAND_OFF_TOOL) return !!p.subagent?.outside
        if (p.harness) return harnessReadsOutside(p.toolName, p.input)
        const tool = ours(p.toolName)
        if (tool) return typeof tool.readsOutside === 'function' ? tool.readsOutside(p.input) : !!tool.readsOutside
        if (p.toolName === USE_WORKTREE_TOOL) return typeof input(p.input).pr === 'number'
        if (p.toolName === FIND_CHATS_TOOL) return !!String(input(p.input).query ?? '').trim()
        return !QUIET_TOOLS.has(p.toolName)
      }),
  )
}

/** What a wait is on, in a few words, for the model told it's replaced: "#642’s checks". */
export function carryOnWords(wait: CarryOn): string {
  if (wait.on.kind === 'checks') return `#${wait.on.pr}’s checks`
  if (wait.on.kind === 'time') return 'a timer'
  return namesList(wait.on.chats.map((c) => quotedTitle(c.title)))
}

/** pockagent's message for the new turn: what happened, and what the model said it would do. */
export function carryOnText(wait: CarryOn, what: string): string {
  return `${what} You asked to carry on when this was done: ${wait.then}`
}

/** Where one chat a wait was on ended up, as the wake-up says it. */
function chatEnded(chat: WaitedChat, reply: LastReply | null): string {
  const name = `[${quotedTitle(chat.title)}](${chatLink(chat.id)})`
  if (chat.how === 'deleted') return `${name} was deleted before it finished, so there’s nothing to pass on.`
  if (chat.state !== 'ended')
    return `${name} is waiting to carry on by itself, and pockagent stopped waiting for it after six hours: read_chat shows where it’s got to.`
  const done = chat.how === 'done' ? ' It was marked done.' : ''
  if (!reply) return `${name} ended without a reply.${done}`
  if (reply.status === 'error')
    return `${name} failed: ${(reply.error ?? 'its reply didn’t finish').replace(/[.!]?$/, '.')}${done}`
  if (reply.status === 'stopped') return `${name} was stopped before it finished.${done}`
  if (reply.status === 'streaming') return `${name}’s reply was cut off when pockagent quit.${done}`
  return `${name} has finished.${done}`
}

/**
 * pockagent's message when the chats a wait was on have ended (or it stopped waiting): where each
 * got to, with a link, and each one's last message attached, cut as read_chat cuts a chat; several
 * share that much between them. The model's note follows, as for any wait.
 */
export function chatsMessage(
  wait: CarryOn & { on: { kind: 'chats' } },
  replies: (LastReply | null)[],
): { text: string; files: AttachmentInput[] } {
  const { chats } = wait.on
  const share = Math.max(MIN_SHARE, Math.floor(MAX_READ / chats.length))
  const files: AttachmentInput[] = chats.flatMap((chat, i) => {
    const reply = chat.how === 'deleted' ? null : replies[i]
    const text = reply?.text.trim()
    if (!reply || !text) return []
    return [
      {
        kind: 'chat' as const,
        name: chat.title,
        mediaType: 'text/markdown',
        data: new TextEncoder().encode(cutText(text, share, 'message')),
        chat: {
          chatId: chat.id,
          title: chat.title,
          form: 'reply' as const,
          ...(reply.outside && { outside: true as const }),
        },
      },
    ]
  })
  const lines = chats.map((chat, i) => chatEnded(chat, replies[i] ?? null))
  const attached = !files.length
    ? ''
    : chats.length === 1
      ? 'Its last message is attached.'
      : files.length === chats.length
        ? 'Their last messages are attached.'
        : `The last ${files.length === 1 ? 'message' : 'messages'} of ${namesList(files.map((f) => quotedTitle(f.name)))} ${files.length === 1 ? 'is' : 'are'} attached.`
  const what =
    chats.length === 1
      ? [lines[0], attached].filter(Boolean).join(' ')
      : ['The chats you started:', lines.map((l) => `- ${l}`).join('\n'), attached].filter(Boolean).join('\n\n')
  return { text: carryOnText(wait, what), files }
}

/**
 * Whether every chat the wait is on has ended, or the rest have waited to carry on by themselves for
 * six hours since each joined.
 */
function settled(wait: CarryOn & { on: { kind: 'chats' } }, now: number): boolean {
  return wait.on.chats.every(
    (c) => c.state === 'ended' || (c.state === 'waits' && now - (c.since ?? wait.askedAt) >= CHATS_GIVE_UP_MS),
  )
}

/**
 * The waits, looked at every minute and whenever a chat stops being busy. One wait a chat: a new
 * one replaces it, as the model's latest plan; a chat started to wait on joins a wait on chats
 * rather than replacing it, so several started together wake it once.
 */
export class CarryOnWatch {
  private running = false
  /** A look at the waits on chats runs, and another was asked for meanwhile. */
  private lookingAtChats = false
  private lookAgain = false
  /** The next look at the waits on chats, for one seen idle a moment ago: when it's due. */
  private soon?: ReturnType<typeof setTimeout>
  private soonAt = Infinity

  constructor(private deps: CarryOnDeps) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }

  list(): CarryOn[] {
    return this.deps.load()
  }

  /**
   * Asks for a wait in the chat, replacing one it had; a chat to wait on joins a wait on chats it
   * had instead (its note the latest given), even one that settled while this reply runs.
   */
  ask(chatId: string, ask: CarryOnAsk, then: string): CarryOn {
    const now = this.now()
    const had = this.deps.load().find((w) => w.chatId === chatId)
    if (ask.kind === 'chat' && had?.on.kind === 'chats') {
      const chats: WaitedChat[] = [
        ...had.on.chats.filter((c) => c.id !== ask.chatId),
        { id: ask.chatId, title: ask.title, ...(ask.model && { model: ask.model }), state: 'running', since: now },
      ]
      const joined: CarryOn = {
        ...had,
        then: then.trim() || had.then,
        on: { kind: 'chats', chats },
        said: chatsSaid(chats),
        ready: undefined,
        stuck: undefined,
      }
      this.put(this.deps.load().map((w) => (w.id === had.id ? joined : w)))
      return joined
    }
    const on: CarryOn['on'] =
      ask.kind === 'time'
        ? { kind: 'time', at: now + Math.max(1, Math.min(MAX_MINUTES, Math.round(ask.minutes))) * 60_000 }
        : ask.kind === 'chat'
          ? {
              kind: 'chats',
              chats: [
                {
                  id: ask.chatId,
                  title: ask.title,
                  ...(ask.model && { model: ask.model }),
                  state: 'running',
                  since: now,
                },
              ],
            }
          : {
              kind: 'checks',
              folder: ask.folder,
              repo: ask.repo,
              pr: ask.pr,
              url: ask.url,
              head: ask.head,
              was: ask.was,
            }
    const wait: CarryOn = {
      id: `${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      chatId,
      askedAt: now,
      then: then.trim() || 'carry on with the task.',
      on,
      said:
        on.kind === 'time'
          ? 'Waiting for the time to come.'
          : on.kind === 'chats'
            ? chatsSaid(on.chats)
            : `Waiting for #${on.pr}’s checks.`,
      // Kept, so undoing the chat it started puts it back.
      ...(on.kind === 'chats' &&
        had &&
        had.on.kind !== 'chats' && {
          replaced: { askedAt: had.askedAt, then: had.then, on: had.on, said: had.said },
        }),
    }
    this.put([...this.deps.load().filter((w) => w.chatId !== chatId), wait])
    return wait
  }

  /**
   * A started chat undone (its chip's Undo, which stops and deletes it): no longer waited on, so
   * undoing it doesn't wake the chat that started it. A wait left on nothing goes, or becomes the
   * timer or checks it replaced again.
   */
  forget(chatId: string): void {
    const list = this.deps.load()
    if (!list.some((w) => w.on.kind === 'chats' && w.on.chats.some((c) => c.id === chatId))) return
    this.put(
      list.flatMap((w): CarryOn[] => {
        if (w.on.kind !== 'chats' || !w.on.chats.some((c) => c.id === chatId)) return [w]
        const chats = w.on.chats.filter((c) => c.id !== chatId)
        if (chats.length) return [{ ...w, on: { kind: 'chats', chats }, said: chatsSaid(chats) }]
        // The timer or checks it replaced, back as they were.
        return w.replaced ? [{ id: w.id, chatId: w.chatId, ...w.replaced }] : []
      }),
    )
    // The others may all have ended already.
    void this.lookAtChats().catch(() => {})
  }

  /** Stops the look due soon, for quitting. */
  stop(): void {
    clearTimeout(this.soon)
    this.soon = undefined
    this.soonAt = Infinity
  }

  /** Stops the chat's wait (or the one with this id): the one stopped, or null. */
  cancel(idOrChat: string): CarryOn | null {
    const list = this.deps.load()
    const wait = list.find((w) => w.id === idOrChat || w.chatId === idOrChat)
    if (!wait) return null
    this.put(list.filter((w) => w !== wait))
    return wait
  }

  /** Looks at every wait: sends the ones that settled. One pass at a time. */
  async tick(): Promise<void> {
    if (this.running) return
    this.running = true
    try {
      // Each as it is now: one stopped, sent or replaced meanwhile is passed over. Waits on chats
      // have their own look, one at a time, which status changes ask for too.
      // One ready is sent here too, in case the chat freed without a status change to send it.
      for (const { id } of this.deps.load().filter((w) => w.on.kind !== 'chats' || w.ready)) {
        const wait = this.deps.load().find((w) => w.id === id)
        if (wait) await this.step(wait).catch(() => {})
      }
    } finally {
      this.running = false
    }
    await this.lookAtChats()
  }

  /**
   * Looks at the waits on chats only: when a chat they're on, or the one waiting, starts or stops
   * being busy or needing you, when one is marked done or deleted, and each minute, so a started
   * chat's end wakes the one waiting on it at once. One look at a time; one asked for during a look
   * runs after it, so no change is missed.
   */
  async lookAtChats(): Promise<void> {
    if (this.lookingAtChats) return void (this.lookAgain = true)
    this.lookingAtChats = true
    try {
      do {
        this.lookAgain = false
        // Not one ready while its chat replied: that goes by `free`, a moment after the chat is
        // free, so a message you queued goes first.
        for (const { id } of this.deps.load().filter((w) => w.on.kind === 'chats' && !w.ready)) {
          const wait = this.deps.load().find((w) => w.id === id)
          if (wait && !wait.ready) await this.step(wait).catch(() => {})
        }
      } while (this.lookAgain)
    } finally {
      this.lookingAtChats = false
    }
  }

  /** A chat stopped being busy: a wait that settled meanwhile goes now. */
  async free(chatId: string): Promise<void> {
    const wait = this.deps.load().find((w) => w.chatId === chatId && w.ready)
    if (wait) await this.fire(wait, wait.ready!)
  }

  private async step(wait: CarryOn): Promise<void> {
    if (!(await this.deps.exists(wait.chatId))) return void this.cancel(wait.id)
    if (wait.ready) return this.fire(wait, wait.ready)
    if (wait.on.kind === 'chats') return this.stepChats(wait as CarryOn & { on: { kind: 'chats' } })
    if (wait.on.kind === 'time') {
      if (this.now() >= wait.on.at) await this.fire(wait, carryOnText(wait, 'The time you asked for is up.'))
      return
    }
    const { folder, repo, pr } = wait.on
    const [view, checks] = await Promise.all([
      this.deps.gh.view(folder, repo, pr),
      this.deps.gh.checks(folder, repo, pr),
    ])
    if (!view.ok || !checks.ok) {
      const { message } = !view.ok ? view : (checks as Extract<typeof checks, { ok: false }>)
      const failingSince = wait.on.failingSince ?? this.now()
      if (this.now() - failingSince >= CANT_ASK_GIVE_UP_MS)
        return this.fire(
          wait,
          carryOnText(wait, `pockagent couldn’t ask GitHub about #${pr} for half an hour: ${message}`),
        )
      return this.update(wait.id, {
        on: { ...wait.on, failingSince },
        said: `Couldn’t ask GitHub (${message}). It tries again in a minute.`,
      })
    }
    const { state, head } = view.value
    let on = wait.on.failingSince === undefined ? wait.on : { ...wait.on, failingSince: undefined }
    // Pushed again since it was asked (by the model, or Merge when green updating the branch):
    // that commit's checks are the ones to wait on now.
    if (state === 'OPEN' && on.head && head !== on.head && on.was && head !== on.was)
      on = { ...on, head, was: head, seenAt: undefined }
    // The checks GitHub lists are its head's: until that's the commit pushed, they're the old one's.
    if (state === 'OPEN' && on.head && head !== on.head) {
      const ours = on.head.slice(0, 7)
      if (this.now() - wait.askedAt < HEAD_WAIT_MS)
        return this.update(wait.id, { said: `Waiting for GitHub to show ${ours}, the commit pushed.` })
      return this.fire(
        wait,
        carryOnText(
          wait,
          `GitHub shows #${pr} at ${head.slice(0, 7)}, not ${ours} from this chat’s folder, so its checks weren’t waited on. Was it pushed?`,
        ),
      )
    }
    if (state === 'OPEN' && on.seenAt === undefined) on = { ...on, seenAt: this.now() }
    if (on !== wait.on) this.update(wait.id, { on })
    const verdict = judgeChecks({ ...wait, on }, state, checks.value, this.now())
    if (verdict.kind === 'wait') return this.update(wait.id, { said: verdict.said })
    await this.fire(wait, verdict.text)
  }

  /**
   * A wait on chats: where each has got to, kept for the row and its tooltip, and once every one
   * has ended, the message. One that ended stays ended, whatever another look saw meanwhile.
   */
  private async stepChats(wait: CarryOn & { on: { kind: 'chats' } }): Promise<void> {
    const looks = await Promise.all(
      wait.on.chats.map((c) => (c.state === 'ended' || !this.deps.look ? null : this.deps.look(c.id))),
    )
    const at = this.now()
    const seen = new Map(
      wait.on.chats.map((c, i): [string, WaitedChat] => {
        const look = looks[i]
        if (!look) return [c.id, c]
        if (look.state === 'deleted') return [c.id, { ...c, state: 'ended', how: 'deleted', idleSince: undefined }]
        if (look.state !== 'idle')
          return [
            c.id,
            { ...c, title: look.title, state: look.state === 'busy' ? 'running' : look.state, idleSince: undefined },
          ]
        // Idle for a moment first: between a reply and the next (its own carry-on, a message queued
        // there), a chat is idle for an instant. A minute after one you stopped, to correct it.
        const grace = look.reply?.status === 'stopped' ? STOPPED_GRACE_MS : CARRY_ON_FREE_MS
        const since = c.idleSince ?? at
        if (at - since < grace) {
          this.lookIn(grace - (at - since))
          return [c.id, { ...c, title: look.title, idleSince: since }]
        }
        const ended: WaitedChat = { ...c, title: look.title, state: 'ended', idleSince: undefined }
        if (look.reply) ended.reply = look.reply.id
        if (look.done) ended.how = 'done'
        return [c.id, ended]
      }),
    )
    // As it is now: stopped, sent, or joined by another chat while it looked. One that ended
    // stays ended, whatever another look saw meanwhile.
    const current = this.deps.load().find((w) => w.id === wait.id)
    if (current?.on.kind !== 'chats') return
    const chats = current.on.chats.map((c) => (c.state === 'ended' ? c : (seen.get(c.id) ?? c)))
    this.update(wait.id, { on: { kind: 'chats', chats }, said: chatsSaid(chats) })
    const next = { ...current, on: { kind: 'chats' as const, chats } }
    // What's kept as `ready` while this chat is busy; the message itself is written as it's sent.
    if (settled(next, at)) return this.fire(next, chatsSaid(chats))
  }

  /** Looks at the waits on chats again in `ms`, unless a look is due sooner already. */
  private lookIn(ms: number): void {
    const at = this.now() + ms
    if (this.soon && this.soonAt <= at) return
    clearTimeout(this.soon)
    this.soonAt = at
    this.soon = setTimeout(() => {
      this.soon = undefined
      this.soonAt = Infinity
      void this.lookAtChats().catch(() => {})
    }, ms + 50)
  }

  /**
   * Sends the message, or keeps it for when the chat is free. Only while the wait is still there:
   * stopped, marked done or sent while GitHub was asked, it isn't sent.
   */
  private async fire(wait: CarryOn, text: string): Promise<void> {
    // Marked done or deleted since, by any path (Move to new chat included): it goes, unsent.
    if (!(await this.deps.exists(wait.chatId))) return void this.cancel(wait.id)
    // A wait on chats: the replies they ended with, read before it's taken off the list, so a
    // failure to read leaves it for the next look.
    const before = this.deps.load().find((w) => w.id === wait.id)
    const replies =
      before?.on.kind === 'chats' && !this.deps.busy(wait.chatId)
        ? await Promise.all(
            before.on.chats.map((c) =>
              c.how === 'deleted' || !this.deps.lastReply ? null : this.deps.lastReply(c.id, c.reply),
            ),
          )
        : null
    const now = this.deps.load().find((w) => w.id === wait.id)
    if (!now) return
    // Joined by another chat since it settled (a start_chat later in the same reply): not yet.
    if (now.on.kind === 'chats' && !settled({ ...now, on: now.on }, this.now()))
      return this.update(wait.id, { ready: undefined, stuck: undefined })
    if (this.deps.busy(wait.chatId)) return this.update(wait.id, { ready: text, stuck: undefined })
    // Read for another list of chats than this one (one joined while they were read): next look.
    if (now.on.kind === 'chats' && (!replies || JSON.stringify(before?.on) !== JSON.stringify(now.on)))
      return void this.lookIn(0)
    // Gone before it's sent, so a second pass, or a new wait asked in the turn, isn't touched.
    this.put(this.deps.load().filter((w) => w.id !== wait.id))
    try {
      if (now.on.kind === 'chats') {
        const message = chatsMessage({ ...now, on: now.on }, replies!)
        await this.deps.send(wait.chatId, message.text, message.files)
      } else await this.deps.send(wait.chatId, text)
    } catch (error) {
      const { message, notStarted } = error as Error & { notStarted?: boolean }
      const said = `Couldn’t carry on yet: ${message.replace(/[.!]?$/, '.')} It tries again in a minute.`
      // A message of yours started first: this one goes once its reply ends. One that couldn't
      // start (the folder held while its branch updates, a spending limit) is tried each minute.
      // Either way, not over a new wait asked meanwhile.
      const retry = notStarted || this.deps.busy(wait.chatId)
      if (retry && !this.deps.load().some((w) => w.chatId === wait.chatId))
        this.put([...this.deps.load(), { ...now, ready: text, ...(notStarted && { said, stuck: true as const }) }])
      // Told once a reason, not each minute the folder stays held.
      if (!retry || (notStarted && now.said !== said)) this.deps.failed(wait.chatId, message)
    }
  }

  private update(id: string, change: Partial<CarryOn>): void {
    const list = this.deps.load()
    const at = list.find((w) => w.id === id)
    if (!at) return
    const next = { ...at, ...change }
    if (JSON.stringify(next) === JSON.stringify(at)) return
    this.put(list.map((w) => (w.id === id ? next : w)))
  }

  private put(list: CarryOn[]): void {
    this.deps.save(list)
    this.deps.changed(list)
  }
}
