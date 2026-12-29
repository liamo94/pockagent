import { resolve } from 'node:path'

/**
 * Folders pockagent is changing with git right now (15.8's Update branch: from the rebase until the
 * push), and why. A chat working in one doesn't start a reply until it's let go, so an agent never
 * finds a rebase half done (Claude Code, seeing one, often runs `git rebase --abort`).
 */
export class FolderHolds {
  private readonly held = new Map<string, string>()

  /** Holds `folder`, saying `why` to whatever can't start; resolves to letting it go. */
  hold(folder: string, why: string): () => void {
    const key = resolve(folder)
    if (this.held.has(key)) throw new Error(this.held.get(key))
    this.held.set(key, why)
    return () => {
      if (this.held.get(key) === why) this.held.delete(key)
    }
  }

  /** Why `folder` is held, or null when it isn't. */
  why(folder: string): string | null {
    return this.held.get(resolve(folder)) ?? null
  }
}
