import type { Chat, Message, MessagePart, SubagentRun, TokenUsage, ToolPart } from './types'

/**
 * Hand-offs: a call that starts a subagent, a fresh agent loop with a context of its own. Claude
 * Code's Agent tool (Task before 2.1) is step 1 of Agents that hand off work; pockagent's own
 * hand_off, on a model on your keys or Claude Code or Codex, is step 2 (core/ai/tools/hand-off.ts),
 * whose worker is a hidden chat. The subagent's own calls say which hand-off they ran under (`ToolPart.parent`), and show
 * folded under it.
 */

/** The names Claude Code's hand-off tool has gone by. */
export const HAND_OFF_TOOLS: ReadonlySet<string> = new Set(['Agent', 'Task'])

/** pockagent's own, for models on your keys. */
export const HAND_OFF_TOOL = 'hand_off'

export const isHandOff = (part: ToolPart): boolean =>
  isWorkerCall(part) || (!!part.harness && (HAND_OFF_TOOLS.has(part.toolName) || part.subagent !== undefined))

/**
 * pockagent's own hand_off, whose worker is a hidden chat: in a reply on your keys, or in Claude
 * Code's or Codex's, which call it as one of ours (its row is then the harness's call).
 */
export const isWorkerCall = (part: ToolPart): boolean => part.toolName === HAND_OFF_TOOL && !part.provider

/** A worker a reply handed off to: a real chat, kept out of the chat list and search. */
export const isWorker = (chat: Pick<Chat, 'handOff'>): boolean => !!chat.handOff

/**
 * A reply's parts copied to another chat (a fork): its workers stay the first chat's, with what
 * they cost, so the copy's rows don't open them or count them.
 */
export const withoutWorkers = (parts: MessagePart[]): MessagePart[] =>
  parts.map((p) => {
    if (p.type !== 'tool' || !p.subagent || !isWorkerCall(p)) return p
    const subagent = { ...p.subagent }
    delete subagent.chatId
    delete subagent.usage
    return { ...p, subagent }
  })

/** Why nothing can be sent in a worker's chat, or written again there. */
export const WORKER_CHAT_IS_READ_ONLY =
  'This is a worker’s chat: it only shows what the worker did. Carry on in the chat that handed off to it.'

/**
 * A chat the chat list, search and the like leave out: a temporary one, gone once you leave it
 * (7.2), or a worker, which its parent's reply shows.
 */
export const unlisted = (chat: Pick<Chat, 'temporary' | 'handOff'>): boolean => chat.temporary || !!chat.handOff

/**
 * How many workers may run (agreed with Liam, 1 January 2027): at once in one reply, the rest
 * waiting their turn, and at most 2 of those on Claude Code or Codex; in one reply in all; and at
 * once across the app, the rest waiting.
 */
export interface HandOffCaps {
  atOnce: number
  /**
   * Of a reply's `atOnce`, how many may be Claude Code or Codex, the heavy ones: each is a program
   * of its own and a copy of the folder. The rest wait their turn.
   */
  harness: number
  perReply: number
  app: number
}

export const HAND_OFF_CAPS: HandOffCaps = { atOnce: 4, harness: 2, perReply: 20, app: 8 }

/**
 * Which of a reply's tool calls fold under a hand-off in the same reply: `under` has each
 * hand-off's calls in order, by its ID, and `folded` all of them, nested ones too. A call whose
 * hand-off isn't in the reply (a reply saved before, or one it carried on) stays where it is, as
 * does one `keepOut` says shows on its own (a card waiting for you, a chip).
 */
export function handOffTree(
  parts: MessagePart[],
  keepOut: (part: ToolPart) => boolean = () => false,
): { under: Map<string, number[]>; folded: Set<number> } {
  const handOffs = new Set(parts.flatMap((p) => (p.type === 'tool' && isHandOff(p) ? [p.toolCallId] : [])))
  const under = new Map<string, number[]>()
  const folded = new Set<number>()
  parts.forEach((part, i) => {
    if (part.type !== 'tool' || !part.parent || part.parent === part.toolCallId) return
    if (!handOffs.has(part.parent) || keepOut(part)) return
    under.set(part.parent, [...(under.get(part.parent) ?? []), i])
    folded.add(i)
  })
  return { under, folded }
}

/**
 * What a chat's messages used, each reply's and its workers' (hand_off), whose cost counts toward
 * the chat: for the chat's total and its info.
 */
export const chatUsages = (messages: Pick<Message, 'usage' | 'parts'>[]): (TokenUsage | null)[] =>
  messages.flatMap((m) => [
    m.usage,
    ...m.parts.flatMap((p) => (p.type === 'tool' && isWorkerCall(p) && p.subagent?.usage ? [p.subagent.usage] : [])),
  ])

/** "Sonnet 5.5" for `claude-sonnet-5-5`, "Haiku 4.5" for `claude-haiku-4-5-20251001`; else as it is. */
export function subagentModelName(id: string): string {
  const match = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(id)
  if (!match) return id
  const [, family, major, minor] = match
  return `${family!.charAt(0).toUpperCase()}${family!.slice(1)} ${major}${minor ? `.${minor}` : ''}`
}

/**
 * A worker running now, for ⌘K's Running page: one of ours (hand_off) or a harness's own subagent,
 * in the reply of chat `chatId`, by its call there (`toolCallId`, which Stop takes).
 */
export interface RunningWorker {
  chatId: string
  toolCallId: string
  /** Its row's words: "Hand off: Compare the plans". */
  task: string
  subagent: SubagentRun
}

/**
 * The hand-offs of a reply still streaming whose workers run or wait their turn: as the row shows
 * them running (one in the background carries on after its call came back). Not a worker's own
 * calls, shown under it.
 */
export function runningHandOffs(parts: MessagePart[]): Omit<RunningWorker, 'chatId'>[] {
  return parts.flatMap((part) => {
    if (part.type !== 'tool' || part.parent || !isHandOff(part)) return []
    const sub = part.subagent ?? {}
    const running = sub.state
      ? sub.state === 'running' || sub.state === 'queued'
      : part.state === 'running' || !!sub.background
    return running ? [{ toolCallId: part.toolCallId, task: part.summary ?? 'Hand off', subagent: sub }] : []
  })
}
