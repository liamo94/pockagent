import { isDue, lastDue } from '@shared/schedule'
import type { SavedPrompt } from '@shared/types'
import type { ChatStore } from '../storage/chat-store'

/**
 * Runs saved prompts on their schedules (9.15). Main calls `check` every minute, when the Mac wakes
 * and when pockagent opens: each prompt whose schedule came due since it last ran runs once, however
 * many times it was due meanwhile (asleep, or closed). It's marked as run before it starts, so a slow
 * or failing run isn't started again.
 */
export class Scheduler {
  private checking = false

  constructor(
    private readonly deps: {
      store: Pick<ChatStore, 'listPrompts' | 'markScheduled'>
      /** Starts one run, due at `due`: QuickChats.scheduled in the app. */
      run: (prompt: SavedPrompt, due: Date) => Promise<unknown>
      /** Told when a run couldn't start, with why. */
      onError?: (prompt: SavedPrompt, error: Error) => void
      now?: () => number
    },
  ) {}

  /** Starts every prompt that's due. Resolves to the IDs it started. */
  async check(): Promise<string[]> {
    // One check at a time: a slow start shouldn't let the next minute's check start it again.
    if (this.checking) return []
    this.checking = true
    try {
      const now = new Date((this.deps.now ?? Date.now)())
      const started: string[] = []
      for (const prompt of await this.deps.store.listPrompts()) {
        if (!prompt.schedule || !isDue(prompt.schedule, prompt.scheduledAt ?? 0, now)) continue
        await this.deps.store.markScheduled(prompt.id, now.getTime())
        started.push(prompt.id)
        await this.deps.run(prompt, lastDue(prompt.schedule, now)!).catch((error: Error) => {
          this.deps.onError?.(prompt, error)
        })
      }
      return started
    } finally {
      this.checking = false
    }
  }
}
