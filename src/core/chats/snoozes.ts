/**
 * Brings snoozed chats back (shared/snooze.ts). In main, not the window, so a chat comes back on
 * time with the window hidden, and its notification with it. One timer, set for the next chat
 * due, and never longer than an hour: a timer doesn't count the time the Mac sleeps, so main also
 * calls check() when it wakes.
 */

/** The longest it waits between looks, in case a timer ran slow. */
export const SNOOZE_LOOK_MAX_MS = 60 * 60_000
/** How soon it looks again after a look failed (the database busy, say). */
export const SNOOZE_RETRY_MS = 60_000

export interface SnoozesDeps {
  /** The snoozed chats, and when each comes back (ChatStore.snoozedChats). */
  snoozed(): Promise<{ id: string; until: number }[]>
  /** Takes them out of Snoozed, at the top of the list (ChatStore.setSnoozed(ids, null)). */
  wake(ids: string[]): Promise<void>
  /** They came back on time: marked unread, and a notification. */
  woke(ids: string[]): void
  now?: () => number
}

export class Snoozes {
  private timer: ReturnType<typeof setTimeout> | undefined
  /** What's snoozed as last looked, for `isSnoozed` without asking the database. */
  private until = new Map<string, number>()
  private stopped = false
  private running: Promise<string[]> | null = null
  private again = false

  constructor(private readonly deps: SnoozesDeps) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }

  /**
   * Brings back the chats that are due and sets the timer for the next. Returns those it brought
   * back. Call it after snoozing or unsnoozing, and when the Mac wakes. One look at a time: a call
   * while one runs looks again after it.
   */
  check(): Promise<string[]> {
    if (this.running) {
      this.again = true
      return this.running
    }
    this.running = this.look().finally(() => {
      this.running = null
      if (this.again) {
        this.again = false
        void this.check().catch(() => {})
      }
    })
    return this.running
  }

  private async look(): Promise<string[]> {
    try {
      const snoozed = await this.deps.snoozed()
      const now = this.now()
      const due = snoozed.filter((s) => s.until <= now).map((s) => s.id)
      this.until = new Map(snoozed.filter((s) => s.until > now).map((s) => [s.id, s.until]))
      if (due.length > 0) {
        await this.deps.wake(due)
        this.deps.woke(due)
      }
      this.schedule(now)
      return due
    } catch (error) {
      // It tries again soon rather than leaving chats snoozed past their time.
      this.schedule(this.now(), SNOOZE_RETRY_MS)
      throw error
    }
  }

  private schedule(now: number, retry?: number): void {
    clearTimeout(this.timer)
    this.timer = undefined
    if (this.stopped || (this.until.size === 0 && retry === undefined)) return
    const next = this.until.size > 0 ? Math.min(...this.until.values()) : Infinity
    const wait = Math.max(0, Math.min(next - now, retry ?? SNOOZE_LOOK_MAX_MS))
    this.timer = setTimeout(() => void this.check().catch(() => {}), wait)
  }

  /** Whether the chat is snoozed, as last looked. */
  isSnoozed(chatId: string): boolean {
    return this.until.has(chatId)
  }

  /**
   * Brings a chat back early, with no notification: something in it needs you (a tool waiting for
   * your answer), which already says so.
   */
  async bringBack(chatId: string): Promise<void> {
    if (!this.until.delete(chatId)) return
    await this.deps.wake([chatId])
    await this.check()
  }

  stop(): void {
    this.stopped = true
    clearTimeout(this.timer)
  }
}
