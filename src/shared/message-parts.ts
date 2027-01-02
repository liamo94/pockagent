import type { Message, MessagePart, TextPart, ToolPart } from './types'

/**
 * Building a reply out of parts as it streams in. Main builds the parts with PartsBuilder and
 * sends each change to the UI as a PartUpdate; the UI applies it with applyPartUpdate. Both
 * sides use this file, so they can't disagree about what a reply looks like.
 */

/** Add text to the part at `index`, or put `part` at `index` (a new part, or a replacement). */
export type PartUpdate = { index: number; append: string } | { index: number; part: MessagePart }

export function applyPartUpdate(parts: MessagePart[], update: PartUpdate): MessagePart[] {
  const next = [...parts]
  if ('part' in update) {
    next[update.index] = update.part
    return next
  }
  const current = next[update.index]
  if (current && (current.type === 'text' || current.type === 'reasoning')) {
    next[update.index] = { ...current, text: current.text + update.append }
  }
  return next
}

/**
 * Applies update number `seq` to a streaming reply. Updates arrive in order, but a reply fetched
 * mid-stream (opening the chat) can already include some, or miss some sent while it was on its
 * way. An update the message already has is skipped. Null means some went missing, so fetch the
 * message again.
 */
export function applyDelta(message: Message, seq: number, update: PartUpdate): Message | null {
  const has = message.seq ?? 0
  if (seq <= has) return message
  if (seq > has + 1) return null
  return { ...message, parts: applyPartUpdate(message.parts, update), seq }
}

/** Collects a streaming reply's parts. Each method returns the update to send to the UI. */
export class PartsBuilder {
  readonly parts: MessagePart[]

  /** Start from `parts` to add to a reply that already has some, e.g. one being continued. */
  constructor(
    parts: MessagePart[] = [],
    private now: () => number = Date.now,
  ) {
    this.parts = [...parts]
  }

  /**
   * Text and thinking stream in pieces: a piece joins the last part if it's the same kind, from the
   * same model call (`step`). Sources that arrived meanwhile don't count: they show at the end
   * (9.4), so text around them stays one.
   */
  append(type: 'text' | 'reasoning', text: string, step?: number): PartUpdate {
    let index = this.parts.length - 1
    while (this.parts[index]?.type === 'source') index--
    const last = this.parts[index]
    if (last?.type === type && last.step === step) {
      this.parts[index] = { ...last, text: last.text + text }
      return { index, append: text }
    }
    const at = step === undefined ? {} : { step }
    // A thought is timed from when it starts (12.13), until endThought.
    return this.add(type === 'reasoning' ? { type, text, startedAt: this.now(), ...at } : { type, text, ...at })
  }

  /**
   * Ends the thought in progress, if there is one, with how long it took (12.13). The reply calls
   * it as anything else arrives, and as it ends. Null when nothing was thinking.
   */
  endThought(): PartUpdate | null {
    const index = this.parts.findLastIndex((p) => p.type === 'reasoning' && p.startedAt !== undefined)
    const part = this.parts[index]
    if (part?.type !== 'reasoning' || part.startedAt === undefined) return null
    const { startedAt, ...rest } = part
    return this.replace(index, { ...rest, ms: Math.max(0, this.now() - startedAt) })
  }

  add(part: MessagePart): PartUpdate {
    this.parts.push(part)
    // A copy, so later changes here can't leak into an update that's already been sent.
    return { index: this.parts.length - 1, part: { ...part } }
  }

  /** Replaces the part at `index` (a step-limit question being answered, 9.5). */
  replace(index: number, part: MessagePart): PartUpdate {
    this.parts[index] = part
    return { index, part: { ...part } }
  }

  /** A page the provider's search drew on (9.4), once each. Null when it's there already. */
  addSource(url: string, title?: string): PartUpdate | null {
    if (this.parts.some((p) => p.type === 'source' && p.url === url)) return null
    return this.add({ type: 'source', url, ...(title && { title }) })
  }

  /** Replaces the tool part with this call ID, e.g. when it finishes running. */
  updateTool(toolCallId: string, change: Partial<Extract<MessagePart, { type: 'tool' }>>): PartUpdate | null {
    const index = this.parts.findIndex((p) => p.type === 'tool' && p.toolCallId === toolCallId)
    const current = this.parts[index]
    if (current?.type !== 'tool') return null
    const part = { ...current, ...change }
    this.parts[index] = part
    return { index, part }
  }
}

/**
 * The parts to save: without a thought that never said anything, as when a provider keeps its
 * thinking to itself, unless it took a second or more, which the reply still tells you: "Thought
 * for 12s" (12.13). While the reply streams, such a thought says it's thinking.
 */
export function partsToSave(parts: MessagePart[]): MessagePart[] {
  return parts.filter((p) => p.type !== 'reasoning' || p.text || (p.ms ?? 0) >= 1000).map(endSubagent)
}

/**
 * A hand-off saved with the reply: a subagent still running (or a worker still waiting its turn)
 * when the reply ended was stopped with it, and nothing can stop it after.
 */
function endSubagent(part: MessagePart): MessagePart {
  if (part.type !== 'tool' || !part.subagent) return part
  const subagent = { ...part.subagent }
  delete subagent.stoppable
  const over = subagent.state === 'running' || subagent.state === 'queued'
  return { ...part, subagent: over ? { ...subagent, state: 'stopped' } : subagent }
}

/**
 * The newest line of a thought as it streams, to show under "Thinking…" (12.13): its last line
 * with words, without Markdown's emphasis and heading marks. Empty when it has none yet.
 */
export function latestLine(text: string): string {
  const line = text.split('\n').findLast((l) => l.trim()) ?? ''
  return line
    .replace(/^\s*#+\s*/, '')
    .replace(/[*_]{1,2}|`/g, '')
    .trim()
}

/** A message's visible text: what Copy, Paste back and search use. */
export function messageText(message: Pick<Message, 'parts'>): string {
  return message.parts
    .flatMap((p) => (p.type === 'text' && p.text ? [p.text] : []))
    .join('\n\n')
    .trim()
}

export const textParts = (text: string, by?: TextPart['by']): MessagePart[] =>
  text ? [{ type: 'text', text, ...(by && { by }) }] : []

/**
 * pockagent wrote this message, not you (15.9: asking the chat's agent to fix a rebase's
 * conflicts). It can't be edited or sent again, and its reply can't be retried or undone: each
 * belongs to a rebase that's over by then.
 */
export const byPockagent = (message: Pick<Message, 'role' | 'parts'> | undefined): boolean =>
  message?.role === 'user' &&
  message.parts.some((p) => p.type === 'text' && p.by === 'pockagent' && !p.carryOn && !p.woke)

/**
 * pockagent wrote this message, either kind: a conflict fix's (`byPockagent`) or the one carrying on
 * after a switch (15.11). Labelled as pockagent's, and never edited.
 */
export const fromPockagent = (message: Pick<Message, 'role' | 'parts'> | undefined): boolean =>
  message?.role === 'user' && message.parts.some((p) => p.type === 'text' && p.by === 'pockagent')

/**
 * The last model call a reply's parts came from, or 0 with none. A tool saved before calls were
 * numbered counts as the first; words and thinking saved before then don't count.
 */
export function lastStep(parts: MessagePart[]): number {
  const steps = parts.map((p) =>
    p.type === 'tool' ? (p.step ?? 1) : p.type === 'text' || p.type === 'reasoning' ? (p.step ?? 0) : 0,
  )
  return Math.max(0, ...steps)
}

/**
 * A reply's tool calls that finished (ran, failed or were refused), which a failed reply keeps
 * for the model (9.2): what they did happened, whatever became of the reply. One that was waiting
 * or running when it failed isn't finished.
 */
export const finishedTools = (parts: MessagePart[]): Extract<MessagePart, { type: 'tool' }>[] =>
  parts.flatMap((p) => (p.type === 'tool' && isFinished(p) ? [p] : []))

const isFinished = (p: ToolPart): boolean => p.state === 'done' || p.state === 'denied' || p.state === 'error'

/**
 * What a failed reply keeps (9.2): its finished tool calls, and what you sent between its steps
 * (9.5), which is yours and was read, in the order they came. Retry goes on from these, and later
 * requests send them. A subagent's call goes with its hand-off: one whose hand-off didn't finish
 * would show on its own, as if the reply had made it.
 */
export function keptOfFailed(parts: MessagePart[]): MessagePart[] {
  const kept = parts.filter((p) => (p.type === 'tool' && isFinished(p)) || p.type === 'steer')
  const ids = new Set(kept.flatMap((p) => (p.type === 'tool' ? [p.toolCallId] : [])))
  return kept.filter((p) => p.type !== 'tool' || !p.parent || p.parent === p.toolCallId || ids.has(p.parent))
}
