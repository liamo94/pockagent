import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import type { Chat } from '@shared/types'
import { filesFolder } from '@shared/worktrees'
import { UpdateLater } from './update-branch'

/**
 * Whether two folders share files: the same, or one inside the other. A chat linked to `app/web`
 * works in the files a rebase of `app` changes (end-of-phase review of Phase 15).
 */
export const sharesFiles = (a: string, b: string): boolean => {
  const [x, y] = [resolve(a), resolve(b)]
  return x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`)
}

/**
 * Folders pockagent is changing with git right now (15.8's Update branch: from the rebase until the
 * push), and why. A chat working in one, or in a folder inside or around it, doesn't start a reply
 * until it's let go, so an agent never finds a rebase half done (Claude Code, seeing one, often
 * runs `git rebase --abort`).
 */
export class FolderHolds {
  private readonly held = new Map<string, string>()
  /** The one pass through each held folder (`letOne`), for the reply that fixes its conflicts. */
  private readonly passes = new Map<string, string>()

  /** Holds `folder`, saying `why` to whatever can't start; resolves to letting it go. */
  hold(folder: string, why: string): () => void {
    const key = resolve(folder)
    const other = this.heldAt(key)
    if (other) throw new UpdateLater(this.held.get(other)!)
    this.held.set(key, why)
    return () => {
      if (this.held.get(key) !== why) return
      this.held.delete(key)
      this.passes.delete(key)
    }
  }

  /**
   * A pass for one reply to start in held `folder` (15.9: the agent fixing the rebase's conflicts),
   * handed to the send that starts it, so nothing else (a message you queued, say) gets there
   * first. Starting uses it up; a new one replaces it.
   */
  letOne(folder: string): string {
    const key = resolve(folder)
    if (!this.held.has(key)) throw new Error('That folder isn’t held.')
    const pass = randomUUID()
    this.passes.set(key, pass)
    return pass
  }

  /** Why a reply can't start in `folder`, or null when it can: it isn't held, or `pass` is its pass. */
  why(folder: string, pass?: string): string | null {
    const key = this.heldAt(resolve(folder))
    const why = key && this.held.get(key)
    if (!key || !why) return null
    if (pass && this.passes.get(key) === pass) {
      this.passes.delete(key)
      return null
    }
    return why
  }

  /** The held folder that shares files with `key`: itself, or one inside or around it. */
  private heldAt(key: string): string | null {
    if (this.held.has(key)) return key
    return [...this.held.keys()].find((held) => sharesFiles(held, key)) ?? null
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
  /** What pockagent is doing, and what to do again, for a switch rather than an update (15.10b). */
  { doing = `updating ${branch}`, again = 'Update the branch' }: { doing?: string; again?: string } = {},
): () => Promise<() => void> {
  return async () => {
    // In the folder, or one inside or around it: the same files (end-of-phase review).
    const working = (await deps.chats()).filter((chat) => {
      const files = filesFolder(chat)
      return !!files && sharesFiles(files, folder)
    })
    const busy = working.find((chat) => deps.isRunning(chat.id))
    if (busy) throw new UpdateLater(`“${busy.title}” is replying in this folder. ${again} once it’s done.`)
    // Another update here (the button, and a waiting merge's): not "send again", which is for chats.
    if (deps.holds.why(folder))
      throw new UpdateLater(
        `pockagent is already ${deps.holds
          .why(folder)!
          .split('. ')[0]!
          .replace(/^pockagent is /, '')}.`,
      )
    return deps.holds.hold(folder, `pockagent is ${doing}. Send again in a moment.`)
  }
}
