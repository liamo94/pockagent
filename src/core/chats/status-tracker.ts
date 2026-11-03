import type { ChatStatus } from '@shared/types'

/**
 * Which chats are streaming, have an unread reply, or failed. Drives the menu bar icon and the
 * dots in the chat list. A chat only counts as seen while it's open and the window is showing.
 */
export class StatusTracker {
  private statuses = new Map<string, ChatStatus>()
  private viewing: string | null = null

  constructor(
    private isWindowVisible: () => boolean,
    private onChange: (statuses: Record<string, ChatStatus>) => void,
  ) {}

  all(): Record<string, ChatStatus> {
    return Object.fromEntries(this.statuses)
  }

  set(chatId: string, status: ChatStatus | null): void {
    if ((this.statuses.get(chatId) ?? null) === status) return
    if (status) this.statuses.set(chatId, status)
    else this.statuses.delete(chatId)
    this.onChange(this.all())
  }

  /** The UI reports which chat is open; seeing a chat clears its unread or error dot. */
  setViewing(chatId: string | null): void {
    this.viewing = chatId
    this.markSeen()
  }

  /** Call when the window appears. */
  markSeen(): void {
    const id = this.viewing
    if (id && this.isWindowVisible() && this.statuses.get(id) !== 'streaming') this.set(id, null)
  }

  isSeen(chatId: string): boolean {
    return this.viewing === chatId && this.isWindowVisible()
  }

  /** A reply ended. Returns true when you weren't looking, so you should be told. */
  finished(chatId: string, outcome: 'complete' | 'stopped' | 'error'): boolean {
    if (this.isSeen(chatId) || outcome === 'stopped') {
      this.set(chatId, null)
      return false
    }
    this.set(chatId, outcome === 'error' ? 'error' : 'unread')
    return true
  }
}
