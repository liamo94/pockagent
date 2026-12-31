import type { PullRequestCheck } from '@shared/github'
import { namesList } from '@shared/merges'
import type { GhAnswer } from '@shared/settled'
import type { CarryOn } from '@shared/waiting'

/**
 * Carry on when done (shared/waiting.ts `CarryOn`). An agent that has pushed and wants CI's answer
 * used to either hold its reply open in one long command or stop and forget. Now it calls
 * carry_on_when_done and ends its reply; the chat shows Waiting, costs nothing, and when the checks
 * finish (or the minutes are up) pockagent sends a message in the chat, so a new turn starts with
 * the result. The agent loop goes on across turns, with pockagent as the one who wakes it.
 */

/** How often it looks: the merge watcher's minute. */
export const CARRY_ON_TICK_MS = 60_000
/** Checks may take a minute to be listed after a push: none listed before this isn't "no checks". */
export const NO_CHECKS_WAIT_MS = 2 * 60_000
/** The longest it waits on checks: past this it carries on anyway, saying they're still running. */
export const CHECKS_GIVE_UP_MS = 6 * 60 * 60_000
/**
 * How long after a chat is free a message that settled meanwhile goes: long enough for one of
 * yours queued in the composer to go first.
 */
export const CARRY_ON_FREE_MS = 1500
/** The longest timer the model can ask for, in minutes. */
export const MAX_MINUTES = 240

/** What GitHub says of a pull request, for a wait on its checks. */
export interface CarryOnGitHub {
  state(folder: string, repo: string, pr: number): Promise<GhAnswer<'OPEN' | 'MERGED' | 'CLOSED'>>
  checks(folder: string, repo: string, pr: number): Promise<GhAnswer<PullRequestCheck[]>>
}

export interface CarryOnDeps {
  gh: CarryOnGitHub
  load(): CarryOn[]
  save(waits: CarryOn[]): void
  changed(waits: CarryOn[]): void
  /** Whether a reply or a summary runs in the chat now: the new turn waits for it to end. */
  busy(chatId: string): boolean
  /** Whether the chat is still there (not deleted): a wait for one that's gone is dropped. */
  exists(chatId: string): Promise<boolean>
  /** Sends pockagent's message in the chat, which starts the new turn. Rejects when it can't. */
  send(chatId: string, text: string): Promise<void>
  /** Sending failed (a spending limit, the folder busy): said where you'll see it. */
  failed(chatId: string, message: string): void
  now?: () => number
}

/** What carry_on_when_done asks for. */
export type CarryOnAsk =
  { kind: 'checks'; folder: string; repo: string; pr: number; url: string } | { kind: 'time'; minutes: number }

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
    if (now - wait.askedAt < NO_CHECKS_WAIT_MS) return { kind: 'wait', said: 'Waiting for its checks to start.' }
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

/** pockagent's message for the new turn: what happened, and what the model said it would do. */
export function carryOnText(wait: CarryOn, what: string): string {
  return `${what} You asked to carry on when this was done: ${wait.then}`
}

/**
 * The waits, looked at every minute and whenever a chat stops being busy. One wait a chat: a new
 * one replaces it, as the model's latest plan.
 */
export class CarryOnWatch {
  private running = false

  constructor(private deps: CarryOnDeps) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }

  list(): CarryOn[] {
    return this.deps.load()
  }

  /** Asks for a wait in the chat, replacing one it had. */
  ask(chatId: string, ask: CarryOnAsk, then: string): CarryOn {
    const now = this.now()
    const on: CarryOn['on'] =
      ask.kind === 'time'
        ? { kind: 'time', at: now + Math.max(1, Math.min(MAX_MINUTES, Math.round(ask.minutes))) * 60_000 }
        : { kind: 'checks', folder: ask.folder, repo: ask.repo, pr: ask.pr, url: ask.url }
    const wait: CarryOn = {
      id: `${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      chatId,
      askedAt: now,
      then: then.trim() || 'carry on with the task.',
      on,
      said: on.kind === 'time' ? 'Waiting for the time to come.' : `Waiting for #${on.pr}’s checks.`,
    }
    this.put([...this.deps.load().filter((w) => w.chatId !== chatId), wait])
    return wait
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
      for (const wait of this.deps.load()) await this.step(wait).catch(() => {})
    } finally {
      this.running = false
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
    if (wait.on.kind === 'time') {
      if (this.now() >= wait.on.at) await this.fire(wait, carryOnText(wait, 'The time you asked for is up.'))
      return
    }
    const { folder, repo, pr } = wait.on
    const [state, checks] = await Promise.all([
      this.deps.gh.state(folder, repo, pr),
      this.deps.gh.checks(folder, repo, pr),
    ])
    if (!state.ok || !checks.ok) {
      const { message } = !state.ok ? state : (checks as Extract<typeof checks, { ok: false }>)
      return this.update(wait.id, { said: `Couldn’t ask GitHub (${message}). It tries again in a minute.` })
    }
    const verdict = judgeChecks(wait as CarryOn & { on: { kind: 'checks' } }, state.value, checks.value, this.now())
    if (verdict.kind === 'wait') return this.update(wait.id, { said: verdict.said })
    await this.fire(wait, verdict.text)
  }

  /** Sends the message, or keeps it for when the chat is free. */
  private async fire(wait: CarryOn, text: string): Promise<void> {
    if (this.deps.busy(wait.chatId)) return this.update(wait.id, { ready: text })
    // Gone before it's sent, so a second pass, or a new wait asked in the turn, isn't touched.
    this.put(this.deps.load().filter((w) => w.id !== wait.id))
    try {
      await this.deps.send(wait.chatId, text)
    } catch (error) {
      // A message of yours started first: this one goes once its reply ends.
      if (this.deps.busy(wait.chatId)) this.put([...this.deps.load(), { ...wait, ready: text }])
      else this.deps.failed(wait.chatId, (error as Error).message)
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
