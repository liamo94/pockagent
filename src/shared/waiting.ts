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
  /** The merges it shows, which Stop waiting cancels: none when it shows the model's own wait. */
  merges: string[]
  /** The model's own wait, when that's what it shows, which Stop waiting cancels instead. */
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
  /**
   * What it waits on. Checks are the ones on `head`, the commit the chat's folder last pushed to
   * the branch when it was asked, so a push GitHub hasn't shown yet isn't judged by the old
   * commit's finished checks; a newer push since is waited on instead. `seenAt`: when GitHub
   * first showed it.
   */
  on:
    | {
        kind: 'checks'
        folder: string
        repo: string
        pr: number
        url: string
        head?: string
        /** GitHub's head when it was asked: still showing it, GitHub hasn't caught up with `head`. */
        was?: string
        seenAt?: number
        /** Since when GitHub couldn't be asked, each minute: past a while it carries on, saying so. */
        failingSince?: number
      }
    | { kind: 'time'; at: number }
    /**
     * Chats this one started with start_chat's `tellMeWhenDone` (DECISIONS.md, Wait for a chat it
     * started): it carries on once every one of them has ended, with their last messages.
     */
    | { kind: 'chats'; chats: WaitedChat[] }
  /** What it last heard, for the tooltip: "Waiting for Checks (Linux).". */
  said: string
  /**
   * Settled while the chat was busy (a reply of yours running): the message for the new turn,
   * sent once the chat is free.
   */
  ready?: string
  /** Ready, but the chat couldn't start a reply (its folder held, a spending limit): tried each minute. */
  stuck?: true
  /**
   * A wait on chats that replaced a timer or checks: put back if Undo takes away every chat it was
   * on, as the model was told that wait had gone only because of them.
   */
  replaced?: Pick<CarryOn, 'askedAt' | 'then' | 'on' | 'said'>
}

/**
 * A chat a wait is on (`CarryOn.on.chats`), as it was at the last look. `running` covers a reply
 * running, summarising, retrying or waiting on its own background commands; `waits`, a chat whose
 * reply ended with a Carry on when done of its own, so it will reply again by itself. `ended` is
 * kept once reached: chatting in it afterwards doesn't hold the wait up again. `how` says why one
 * ended without a reply of its own: deleted, or marked done.
 */
export interface WaitedChat {
  id: string
  title: string
  /** The model or app it was started on, as the model named it ("Codex"): only when it named one. */
  model?: string
  state: 'running' | 'needs-you' | 'waits' | 'ended'
  how?: 'deleted' | 'done'
  /**
   * Since when it's been seen with nothing running: it counts as ended only after a moment of that
   * (a minute after a reply you stopped, so a correction you type goes first), since a chat is
   * idle for an instant between a reply and the next (its own Carry on when done, a queued message).
   */
  idleSince?: number
  /** The reply it ended with, by message ID: what the wake-up passes on, whatever's said there later. */
  reply?: string
  /** When it joined the wait: six hours waiting to carry on by itself count from then. */
  since?: number
}

/**
 * What the chat waits on, or null. The merges asked for in it, not the layers of a chain asked
 * along with one (they're cancelled with it), though a layer that needs you is shown in the
 * top's place, and one left waiting after its top ended counts as asked. Several say their
 * numbers: "Waiting on #3 and #4".
 */
export function chatWait(chatId: string, merges: MergeRequest[], carryOns: CarryOn[] = []): ChatWait | null {
  const active = merges.filter((r) => r.chatId === chatId && mergeActive(r))
  const ids = new Set(active.map((r) => r.id))
  const asked = active.filter((r) => !r.addedFor || !ids.has(r.addedFor))
  // Each by what holds it up: a layer below it that needs you, else itself.
  const shown = asked.map((r) => active.find((layer) => layer.addedFor === r.id && layer.you) ?? r)
  const you = shown.filter((r) => r.you)
  const carryOn = carryOns.find((w) => w.chatId === chatId)
  // The model's own wait says what the chat does next, unless a merge waits on you. Stop waiting
  // stops what the row shows: the model's wait, or else the merges.
  if (carryOn && !you.length)
    return {
      label: carryOnLabel(carryOn),
      detail: carryOn.said,
      since: carryOn.askedAt,
      // A chat it waits on has a card waiting for you: amber, as a merge that needs you is.
      needsYou: !carryOn.ready && carryOn.on.kind === 'chats' && carryOn.on.chats.some((c) => c.state === 'needs-you'),
      merges: [],
      carryOn: carryOn.id,
    }
  if (!asked.length) return null
  const first = you[0] ?? shown[0]!
  const label =
    shown.length === 1 || you.length === 1
      ? mergeWaitLabel(first, merges)
      : you.length
        ? `${namesList(you.map(mergedPrs))} need you`
        : `Waiting on ${namesList(shown.map(mergedPrs))}`
  return {
    label,
    detail: first.said,
    since: Math.min(...asked.map((r) => r.askedAt)),
    needsYou: !!you.length,
    merges: asked.map((r) => r.id),
  }
}

/** "Waiting on #642’s checks", "Carries on at 14:32", "Waiting on “Review #512” in Codex". */
function carryOnLabel(carryOn: CarryOn): string {
  if (carryOn.ready) return carryOn.stuck ? 'Carries on once it can' : 'Carries on after this reply'
  if (carryOn.on.kind === 'checks') return `Waiting on #${carryOn.on.pr}’s checks`
  if (carryOn.on.kind === 'chats') return chatsLabel(carryOn.on.chats)
  return `Carries on at ${dateFormat(locale(), { hour: 'numeric', minute: '2-digit' }).format(carryOn.on.at)}`
}

/** A chat's title in quotes, cut short enough for a row: "“Review #512”". */
export const quotedTitle = (title: string): string =>
  `“${title.length > 40 ? `${title.slice(0, 39).trimEnd()}…` : title}”`

/**
 * What a wait on chats shows: the one that needs you, else the ones still going. One says where it
 * runs when the model named that ("Waiting on “Review #512” in Codex"); more than two, how many.
 */
function chatsLabel(chats: WaitedChat[]): string {
  const you = chats.find((c) => c.state === 'needs-you')
  if (you) return `Needs you in ${quotedTitle(you.title)}`
  const going = chats.filter((c) => c.state !== 'ended')
  const shown = going.length ? going : chats
  if (shown.length === 1)
    return `Waiting on ${quotedTitle(shown[0]!.title)}${shown[0]!.model ? ` in ${shown[0]!.model}` : ''}`
  if (shown.length === 2) return `Waiting on ${namesList(shown.map((c) => quotedTitle(c.title)))}`
  return `Waiting on ${shown.length} chats`
}

/**
 * Where each chat a wait is on has got to, for the tooltip: "“Review #512” is replying.",
 * "“Tests” needs you. “Docs” has finished."
 */
export function chatsSaid(chats: WaitedChat[]): string {
  return chats
    .map((c) => {
      const name = quotedTitle(c.title)
      if (c.how === 'deleted') return `${name} was deleted.`
      if (c.how === 'done') return `${name} was marked done.`
      if (c.state === 'ended') return `${name} has finished.`
      if (c.state === 'needs-you') return `${name} needs you.`
      if (c.state === 'waits') return `${name} waits to carry on.`
      return `${name} is replying.`
    })
    .join(' ')
}

/** One merge's few words. */
function mergeWaitLabel(request: MergeRequest, merges: MergeRequest[]): string {
  const prs = mergedPrs(request)
  // Amber says it's yours: the words say what, short enough for a row beside its title.
  if (request.you) return request.failed?.length ? `${prs}’s ${checkWord(request.failed)} failed` : `${prs} needs you`
  if (request.status === 'merging') return `Merging ${prs}…`
  if (request.status === 'queued') return `${prs} is in ${request.base}’s merge queue`
  // A chain's next one up waits for the one below while that's still to merge.
  const below = request.after && merges.some((r) => mergeActive(r) && r.repo === request.repo && r.pr === request.after)
  if (below) return `Waiting for #${request.after} to merge first`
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
