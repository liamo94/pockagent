import { DONE_MS, isBusy, type Activity, type ChatStatus } from '@shared/chat-status'

/**
 * Each chat's status (shared/chat-status.ts): replying (and what it's doing), compacting, an unread
 * reply or a failed one. Drives the menu bar icon, the dots in the chat list and whether a chat is
 * busy. A chat only counts as seen while it's open and the window is showing.
 */
export class StatusTracker {
  private statuses = new Map<string, ChatStatus>()
  private viewing: string | null = null
  /** Each chat's timer that clears done: a newer finish replaces it, so an old one never cuts it short. */
  private doneTimers = new Map<string, ReturnType<typeof setTimeout>>()
  /** Workers (hand_off): their status is kept, for the runner, but no list or icon shows it. */
  private hidden = new Set<string>()

  constructor(
    private isWindowVisible: () => boolean,
    private onChange: (statuses: Record<string, ChatStatus>) => void,
    private now: () => number = Date.now,
  ) {}

  all(): Record<string, ChatStatus> {
    return Object.fromEntries([...this.statuses].filter(([id]) => !this.hidden.has(id)))
  }

  /**
   * Keeps a chat's status out of what lists and the menu bar show: a worker's, which its parent's
   * reply shows instead. Its reply never counts as unseen.
   */
  hide(chatId: string): void {
    this.hidden.add(chatId)
  }

  get(chatId: string): ChatStatus | null {
    return this.statuses.get(chatId) ?? null
  }

  /**
   * A busy status is stamped with when the chat became busy (12.19), kept as it goes from
   * summarising to replying, waiting on a retry or on you, so the list can say how long it's run.
   */
  set(chatId: string, given: ChatStatus | null): void {
    const was = this.get(chatId)
    let status = isBusy(given) ? { ...given, since: (isBusy(was) && was.since) || this.now() } : given
    // What it's doing outlasts a retry, and a wait for you, so a tool you allow says it's running
    // again. A wait brings its own (the tool that asks), or has none (Keep going?, a sign-in).
    if (
      status?.type === 'replying' &&
      !status.activity &&
      !status.needsYou &&
      was?.type === 'replying' &&
      was.activity
    ) {
      status = { ...status, activity: was.activity }
    }
    if (JSON.stringify(was) === JSON.stringify(status)) return
    if (status) this.statuses.set(chatId, status)
    else this.statuses.delete(chatId)
    if (!this.hidden.has(chatId)) this.onChange(this.all())
  }

  /** What a running reply is doing now (its second line in the chat list). Ignored once it isn't replying. */
  doing(chatId: string, activity: Activity): void {
    const was = this.get(chatId)
    if (was?.type === 'replying') this.set(chatId, { ...was, activity })
  }

  /** The UI reports which chat is open; seeing a chat clears its unread or error dot. */
  setViewing(chatId: string | null): void {
    this.viewing = chatId
    this.markSeen()
  }

  /** Call when the window appears. A done chat keeps its dot until its few seconds are up. */
  markSeen(): void {
    const id = this.viewing
    const status = this.get(id ?? '')
    if (id && this.isWindowVisible() && !isBusy(status) && status?.type !== 'done') this.set(id, null)
  }

  isSeen(chatId: string): boolean {
    return this.viewing === chatId && this.isWindowVisible()
  }

  /**
   * A reply ended. Returns true when you weren't looking, so you should be told. One you watched
   * finish shows done for a few seconds; a stopped one, or a failure you can see, shows nothing.
   */
  finished(chatId: string, outcome: 'complete' | 'stopped' | 'error'): boolean {
    if (this.hidden.has(chatId)) {
      this.set(chatId, null)
      return false
    }
    if (this.isSeen(chatId) && outcome === 'complete') {
      this.set(chatId, { type: 'done', at: this.now() })
      clearTimeout(this.doneTimers.get(chatId))
      this.doneTimers.set(
        chatId,
        setTimeout(() => {
          this.doneTimers.delete(chatId)
          if (this.get(chatId)?.type === 'done') this.set(chatId, null)
        }, DONE_MS),
      )
      return false
    }
    if (this.isSeen(chatId) || outcome === 'stopped') {
      this.set(chatId, null)
      return false
    }
    this.set(chatId, { type: outcome === 'error' ? 'error' : 'unread' })
    return true
  }
}
