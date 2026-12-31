import { dateFormat } from './format'
import { locale } from './locale'
import { mergeActive, mergedPrs, namesList, type MergeRequest } from './merges'

/**
 * Waiting (Liam: "like waiting for CI to turn green. This should maybe be different from
 * 'running'"): a chat that isn't replying but waits on something outside it: a Merge when green
 * (15.6), or a wait its model asked for (Carry on when done, `CarryOn`). It isn't a ChatStatus: a
 * chat can wait and have an unread reply at once, and the wait outlives every reply in between.
 * It's worked out from the merges and waits each time, so there's one copy of what's waited on, and
 * it costs nothing: Quit, sending and Compact don't wait for it.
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
  /** The model's own wait, if it asked for one, which Stop waiting cancels too. */
  carryOn?: string
}

/**
 * Carry on when done: the model asked pockagent to start a new turn in the chat once something
 * settles, so its reply could end rather than sit polling. A pull request's checks finishing, or a
 * few minutes going by. Kept in state.json, so a restart picks it up.
 */
export interface CarryOn {
  id: string
  chatId: string
  askedAt: number
  /** What the model will do then, in its words: sent back to it with the result. */
  then: string
  /** What it waits on. */
  on: { kind: 'checks'; folder: string; repo: string; pr: number; url: string } | { kind: 'time'; at: number }
  /** What it last heard, for the tooltip: "Waiting for Checks (Linux).". */
  said: string
  /**
   * Settled while the chat was busy (a reply of yours running): the message for the new turn,
   * sent once the chat is free.
   */
  ready?: string
}

/**
 * What the chat waits on, or null. The merges asked for in it, not the layers of a chain asked
 * along with one (they're cancelled with it). Several say their numbers: "Waiting on #3 and #4".
 */
export function chatWait(chatId: string, merges: MergeRequest[], carryOns: CarryOn[] = []): ChatWait | null {
  const mine = merges.filter((r) => r.chatId === chatId && mergeActive(r) && !r.addedFor)
  const carryOn = carryOns.find((w) => w.chatId === chatId)
  // The model's own wait says what the chat does next, unless a merge waits on you.
  if (carryOn && !mine.some((r) => r.you))
    return {
      label: carryOnLabel(carryOn),
      detail: carryOn.said,
      since: carryOn.askedAt,
      needsYou: false,
      merges: mine.map((r) => r.id),
      carryOn: carryOn.id,
    }
  const also = carryOn ? { carryOn: carryOn.id } : {}
  if (!mine.length) return null
  const you = mine.filter((r) => r.you)
  const shown = you[0] ?? mine[0]!
  const since = Math.min(...mine.map((r) => r.askedAt))
  const ids = mine.map((r) => r.id)
  if (mine.length > 1) {
    const prs = namesList(mine.map(mergedPrs))
    const label = you.length ? `${prs} need you` : `Waiting on ${prs}`
    return { label, detail: shown.said, since, needsYou: !!you.length, merges: ids, ...also }
  }
  return { label: mergeWaitLabel(shown), detail: shown.said, since, needsYou: !!shown.you, merges: ids, ...also }
}

/** "Waiting on #642’s checks", "Carries on at 14:32". */
function carryOnLabel(carryOn: CarryOn): string {
  if (carryOn.ready) return 'Carries on after this reply'
  if (carryOn.on.kind === 'checks') return `Waiting on #${carryOn.on.pr}’s checks`
  return `Carries on at ${dateFormat(locale(), { hour: 'numeric', minute: '2-digit' }).format(carryOn.on.at)}`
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
export function chatWaits(merges: MergeRequest[], carryOns: CarryOn[] = []): Record<string, ChatWait> {
  const ids = new Set([...merges.filter(mergeActive).map((r) => r.chatId), ...carryOns.map((w) => w.chatId)])
  return Object.fromEntries(
    [...ids].flatMap((id) => {
      const wait = chatWait(id, merges, carryOns)
      return wait ? [[id, wait] as const] : []
    }),
  )
}
