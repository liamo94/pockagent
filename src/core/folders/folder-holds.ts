import { resolve } from 'node:path'
import type { Chat } from '@shared/types'
import { filesFolder } from '@shared/worktrees'
import { UpdateLater } from './update-branch'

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
    if (this.held.has(key)) throw new UpdateLater(this.held.get(key)!)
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

/**
 * Update branch's `hold` (15.8) for `folder`: just before the rebase, it refuses if a chat working
 * there is replying or starting to (`isRunning`), as an agent seeing its branch rebased under it
 * would be lost, and stops any from starting until the push is done. The chats are listed then, not
 * before the fetch (15.8 review: one made in the folder while it fetched wasn't asked about).
 */
export function updateHold(
  deps: { chats: () => Promise<Chat[]>; isRunning: (chatId: string) => boolean; holds: FolderHolds },
  folder: string,
  branch: string,
): () => Promise<() => void> {
  return async () => {
    const working = (await deps.chats()).filter((chat) => filesFolder(chat) === folder)
    const busy = working.find((chat) => deps.isRunning(chat.id))
    if (busy) throw new UpdateLater(`“${busy.title}” is replying in this folder. Update the branch once it’s done.`)
    // Another update here (the button, and a waiting merge's): not "send again", which is for chats.
    if (deps.holds.why(folder)) throw new UpdateLater(`pockagent is already updating ${branch}.`)
    return deps.holds.hold(folder, `pockagent is updating ${branch}. Send again in a moment.`)
  }
}
