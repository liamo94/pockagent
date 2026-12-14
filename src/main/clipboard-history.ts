import type { RunHelper } from '@core/ai/harness/helper/helper'
import type { ChatStore } from '@core/storage/chat-store'
import type { ClipboardOffers } from './clipboard'

/**
 * Clipboard history (10.3): while it's on, the helper says when the clipboard changes and what you
 * copied goes in the encrypted database, the newest 100 for a week. Concealed items and what
 * pockagent copied itself are left out (ClipboardOffers.snapshot). Turned off, it stops watching and
 * what it kept is cleared.
 */

export const KEEP_COUNT = 100
export const KEEP_DAYS = 7
const DAY_MS = 24 * 60 * 60 * 1000

export class ClipboardHistory {
  private watching: AbortController | null = null

  constructor(
    private deps: { run: RunHelper | null; clipboard: ClipboardOffers; store: ChatStore; now?: () => number },
  ) {}

  /** Since when entries are kept. */
  since(): number {
    return (this.deps.now ?? Date.now)() - KEEP_DAYS * DAY_MS
  }

  /**
   * Deletes what's past a week (or the newest 100) even when nothing new is copied, so "a week"
   * holds on disk, not only in the list (Review 2): when it starts, when you look, and hourly.
   */
  prune(): Promise<void> {
    return this.deps.store.pruneClipboardHistory({ count: KEEP_COUNT, since: this.since() }).catch(() => {})
  }

  /** Watches while `on`; turning it off stops, and clears what was kept. */
  apply(on: boolean): void {
    if (on && !this.watching) this.watch()
    else if (!on && this.watching) {
      this.watching.abort()
      this.watching = null
      void this.deps.store.clearClipboardHistory().catch(() => {})
    }
  }

  stop(): void {
    this.watching?.abort()
    this.watching = null
  }

  private watch(): void {
    const { run } = this.deps
    if (!run) return
    const watching = new AbortController()
    this.watching = watching
    void this.prune()
    const hourly = setInterval(() => void this.prune(), 60 * 60 * 1000)
    watching.signal.addEventListener('abort', () => clearInterval(hourly))
    void (async () => {
      // If the helper stops by itself, it starts again a moment later, while still on.
      while (!watching.signal.aborted) {
        try {
          for await (const line of run('clipboard-watch', {}, watching.signal))
            if (line.type === 'changed') await this.keep()
        } catch {
          // Stopped, or the helper failed: tried again below unless it was stopped.
        }
        if (!watching.signal.aborted) await new Promise((resolve) => setTimeout(resolve, 5000))
      }
    })()
  }

  private async keep(): Promise<void> {
    const copied = await this.deps.clipboard.snapshot().catch(() => null)
    if (!copied) return
    await this.deps.store.addClipboardEntry(copied, { count: KEEP_COUNT, since: this.since() }).catch(() => {})
  }
}
