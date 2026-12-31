import { mergeActive, mergedPrs, namesList, type MergeRequest } from './merges'

/**
 * Waiting (Liam: "like waiting for CI to turn green. This should maybe be different from
 * 'running'"): a chat that isn't replying but waits on something outside it, today a Merge when
 * green (15.6). It isn't a ChatStatus: a chat can wait and have an unread reply at once, and the
 * wait outlives every reply in between. It's worked out from the merges each time, so there's one
 * copy of what's waited on, and it costs nothing: Quit, sending and Compact don't wait for it.
 */
export interface ChatWait {
  /** In a few words, for the chat list's second line, ⌘K and the menu bar: "Waiting on #606’s checks". */
  label: string
  /** What it says in full, for a tooltip: the merge card's sentence. */
  detail: string
  /** When it began: the first merge was asked then. */
  since: number
  /** It waits on you (a failed check, a review, conflicts): shown as Needs you, not as Waiting. */
  needsYou: boolean
  /** The merges it waits on, which Stop waiting cancels. */
  merges: string[]
}

/**
 * What the chat waits on, or null. The merges asked for in it, not the layers of a chain asked
 * along with one (they're cancelled with it). Several say their numbers: "Waiting on #3 and #4".
 */
export function chatWait(chatId: string, merges: MergeRequest[]): ChatWait | null {
  const mine = merges.filter((r) => r.chatId === chatId && mergeActive(r) && !r.addedFor)
  if (!mine.length) return null
  const you = mine.filter((r) => r.you)
  const shown = you[0] ?? mine[0]!
  const since = Math.min(...mine.map((r) => r.askedAt))
  const ids = mine.map((r) => r.id)
  if (mine.length > 1) {
    const prs = namesList(mine.map(mergedPrs))
    const label = you.length ? `${prs} need you` : `Waiting on ${prs}`
    return { label, detail: shown.said, since, needsYou: !!you.length, merges: ids }
  }
  return { label: mergeWaitLabel(shown), detail: shown.said, since, needsYou: !!shown.you, merges: ids }
}

/** One merge's few words. */
function mergeWaitLabel(request: MergeRequest): string {
  const prs = mergedPrs(request)
  // Amber says it's yours: the words say what, short enough for a row beside its title.
  if (request.you) return request.failed?.length ? `${prs}’s ${checkWord(request.failed)} failed` : `${prs} needs you`
  if (request.status === 'merging') return `Merging ${prs}…`
  if (request.status === 'queued') return `${prs} is in ${request.base}’s merge queue`
  if (request.place) return `Waiting for #${request.place.after} to merge first`
  return `Waiting on ${prs}’s checks`
}

const checkWord = (failed: string[]): string => (failed.length === 1 ? failed[0]! : 'checks')

/** Each chat's wait, for the menu bar's Active list. */
export function chatWaits(merges: MergeRequest[]): Record<string, ChatWait> {
  const ids = new Set(merges.filter(mergeActive).map((r) => r.chatId))
  return Object.fromEntries(
    [...ids].flatMap((id) => {
      const wait = chatWait(id, merges)
      return wait ? [[id, wait] as const] : []
    }),
  )
}
