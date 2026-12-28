import type { CliLine } from '@shared/cli'
import { isBusy, statusLabel, type ChatStatus } from '@shared/chat-status'
import { alwaysAsks } from '../ai/tools/approval'
import { applyPartUpdate, messageText } from '@shared/message-parts'
import { withoutLinkMarker } from '@shared/link-project'
import { withoutMarker } from '@shared/needs-harness'
import { costOf } from '@shared/pricing'
import type { AppEvent, Message, MessagePart } from '@shared/types'

/**
 * What the command-line tool prints of a reply (10.8), from the app's own events for `chatId`: its
 * text as it grows (not its thinking or tool calls), a line when a tool waits for you in the app, and
 * the end. The first reply in the chat after it's made is the one followed.
 */
export class ReplyLines {
  private messageId: string | null = null
  private parts: MessagePart[] = []
  private printed = 0
  private waiting = new Set<string>()
  /** Whether the chat has been seen busy, so it going quiet without a reply means it ended. */
  private busy = false
  /** Why the reply failed before there was one to say so (a toast for this chat). */
  private failure: string | null = null
  private ended = false
  /** What the reply was last said to be doing. */
  private doing = ''

  /** `since`: when the request came in; a reply made before it isn't this one (end-of-phase review). */
  constructor(
    private chatId: string,
    private since = 0,
  ) {}

  read(event: AppEvent): CliLine[] {
    if (this.ended) return []
    if (event.type === 'message-delta' && event.chatId === this.chatId) {
      if (!this.follows(event.messageId)) return []
      this.parts = applyPartUpdate(this.parts, event.update)
      return this.lines(null)
    }
    // A stopped reply can be added already ended (Stop while older messages were summarised).
    if (
      (event.type === 'message-updated' || event.type === 'message-added') &&
      event.message.chatId === this.chatId &&
      event.message.role === 'assistant'
    ) {
      // An earlier reply in the chat can change too (carrying on a chat with --chat).
      if (event.message.createdAt < this.since) return []
      if (!this.follows(event.message.id)) return []
      this.parts = event.message.parts
      return this.lines(event.message)
    }
    if (event.type === 'toast' && event.kind === 'error' && event.chatId === this.chatId) {
      this.failure = event.message
      return []
    }
    // The chat stopped running with no reply to end: it failed before writing one (CLI review).
    if (event.type === 'statuses') {
      const status = event.statuses[this.chatId]
      if (isBusy(status)) {
        this.busy = true
        return this.activity(status)
      }
      if (this.busy) return this.end({ type: 'error', message: this.failure ?? 'The reply stopped before it began.' })
    }
    return []
  }

  /**
   * What it's doing in a few words, as the chat list says it (CLI review), when that changes: none
   * while it writes, since the text says so, nor while a tool waits for you, which `waiting` says.
   */
  private activity(status: ChatStatus): CliLine[] {
    const writing = status.type === 'replying' && status.activity?.type === 'writing'
    const needsYou = status.type === 'replying' && status.needsYou
    const text = writing || needsYou ? '' : statusLabel(status)
    if (text === this.doing) return []
    this.doing = text
    return [{ type: 'activity', text }]
  }

  private follows(messageId: string): boolean {
    this.messageId ??= messageId
    return this.messageId === messageId
  }

  private end(line: CliLine): CliLine[] {
    this.ended = true
    return [line]
  }

  /** New text, tools now waiting, and the end once `message` is done. */
  private lines(message: Message | null): CliLine[] {
    const lines: CliLine[] = []
    // The markers the app turns into notes (9.17's, link-project's) aren't printed: held back while
    // the reply streams, and taken out by the app once it's done.
    const raw = messageText({ parts: this.parts } as Message)
    const text = !message || message.status === 'streaming' ? withoutMarker(withoutLinkMarker(raw).text) : raw
    if (text.length > this.printed) {
      lines.push({ type: 'text', text: text.slice(this.printed) })
      this.printed = text.length
    }
    for (const part of this.parts) {
      if (part.type !== 'tool') continue
      const asking = part.state === 'awaiting-approval'
      if (asking && !this.waiting.has(part.toolCallId)) {
        this.waiting.add(part.toolCallId)
        lines.push({
          type: 'waiting',
          tool: part.toolName,
          toolCallId: part.toolCallId,
          summary: part.summary ?? callText(part.toolName, part.input),
          // A question, or a plan to read, needs its card in the app.
          canAnswer: !alwaysAsks(part.toolName),
          ...(part.scope && { scope: part.scope }),
        })
      } else if (!asking && this.waiting.delete(part.toolCallId)) {
        lines.push({ type: 'settled', toolCallId: part.toolCallId })
      }
    }
    if (!message || message.status === 'streaming') return lines
    if (message.status === 'error')
      return [...lines, ...this.end({ type: 'error', message: message.error ?? 'The reply failed.' })]
    if (message.status === 'stopped') return [...lines, ...this.end({ type: 'stopped' })]
    const usage = message.usage
    return [
      ...lines,
      ...this.end({
        type: 'done',
        usage: usage ? { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, cost: costOf(usage) } : null,
        ...(message.format?.fits !== undefined && { fits: message.format.fits }),
      }),
    ]
  }
}

/** A call with no summary of its own, in a line: its name and the start of what it was given. */
function callText(toolName: string, input: unknown): string {
  const given = input === undefined ? '' : JSON.stringify(input)
  if (!given || given === '{}') return toolName
  return `${toolName} ${given.length > 160 ? `${given.slice(0, 160)}…` : given}`
}
