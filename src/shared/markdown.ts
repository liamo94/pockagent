import { messageText } from './message-parts'
import type { Chat, Message, ModelRef } from './types'

/**
 * A chat as one Markdown document: its title, then each message under who wrote it. Your
 * attachments are listed by name. Summaries, thinking and tool calls are left out, since the
 * messages they stand for or led to are already there. What you sent while a reply worked (9.5)
 * is yours, between the reply's text before and after it.
 */
export function chatToMarkdown(
  chat: Pick<Chat, 'title'>,
  messages: Message[],
  modelName: (ref: ModelRef) => string = (ref) => ref.modelId,
): string {
  const section = (author: string, body: string): string[] => (body ? [`## ${author}\n\n${body}`] : [])
  const sections = messages.flatMap((m) => {
    if (m.role === 'summary') return []
    const author = m.role === 'user' ? 'You' : m.model ? modelName(m.model) : 'Assistant'
    const attached = m.attachments.length > 0 ? `_Attached: ${m.attachments.map((a) => a.name).join(', ')}_` : ''
    // A reply you steered is cut at each message you sent, which goes between.
    const steers = m.parts.flatMap((p, i) => (p.type === 'steer' ? [{ at: i, text: p.text.trim() }] : []))
    return [{ at: -1, text: '' }, ...steers].flatMap((steer, n) => [
      ...section('You', steer.text),
      ...section(
        author,
        [n === 0 ? attached : '', messageText({ parts: m.parts.slice(steer.at + 1, steers[n]?.at) })]
          .filter(Boolean)
          .join('\n\n'),
      ),
    ])
  })
  return [`# ${chat.title}`, ...sections].join('\n\n') + '\n'
}

/**
 * What part of a chat to export (11.10): all of it, one message (a reply with the question it
 * answers, if `question`), or everything from a message on.
 */
export type ChatPart =
  { kind: 'whole' } | { kind: 'message'; messageId: string; question: boolean } | { kind: 'from'; messageId: string }

/**
 * The messages a part of a chat covers, from the branch on screen. A reply's question is the
 * message of yours before it. Null if its message isn't there any more.
 */
export function partOfChat(messages: Message[], part: ChatPart): Message[] | null {
  if (part.kind === 'whole') return messages
  const at = messages.findIndex((m) => m.id === part.messageId)
  if (at === -1) return null
  if (part.kind === 'from') return messages.slice(at)
  const message = messages[at]!
  if (!part.question || message.role !== 'assistant') return [message]
  const asked = messages.slice(0, at).findLast((m) => m.role === 'user')
  return asked ? [asked, message] : [message]
}

/** A part as the window sent it, checked: anything else is the whole chat's. */
export function readChatPart(sent: unknown): ChatPart {
  if (typeof sent !== 'object' || sent === null) return { kind: 'whole' }
  const { kind, messageId, question } = sent as Record<string, unknown>
  if (kind === 'message' && typeof messageId === 'string') return { kind, messageId, question: question === true }
  if (kind === 'from' && typeof messageId === 'string') return { kind, messageId }
  return { kind: 'whole' }
}

/** The code in the last fenced code block of some Markdown, without its fences, or null. */
export function lastCodeBlock(markdown: string): string | null {
  // A fence is three or more backticks or tildes; it closes with at least as many of the same.
  const blocks = [...markdown.matchAll(/^ {0,3}(`{3,}|~{3,})[^\n]*\n([\s\S]*?)^ {0,3}\1[`~]*[ \t]*$/gm)]
  const code = blocks.at(-1)?.[2]
  return code === undefined ? null : code.replace(/\n$/, '')
}

/** A file name for a chat's Markdown: its title, without characters macOS or editors trip on. */
export function markdownFileName(title: string): string {
  const name = title
    .replace(/[/\\:*?"<>|]/g, ' ')
    .replace(/^\.+/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100)
    .trim()
  return `${name || 'Untitled'}.md`
}
