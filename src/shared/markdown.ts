import { messageText } from './message-parts'
import type { Chat, Message, ModelRef } from './types'

/**
 * A chat as one Markdown document: its title, then each message under who wrote it. Your
 * attachments are listed by name. Summaries, thinking and tool calls are left out, since the
 * messages they stand for or led to are already there.
 */
export function chatToMarkdown(
  chat: Pick<Chat, 'title'>,
  messages: Message[],
  modelName: (ref: ModelRef) => string = (ref) => ref.modelId,
): string {
  const sections = messages.flatMap((m) => {
    if (m.role === 'summary') return []
    const text = messageText(m)
    const attached = m.attachments.length > 0 ? `_Attached: ${m.attachments.map((a) => a.name).join(', ')}_` : ''
    const body = [attached, text].filter(Boolean).join('\n\n')
    if (!body) return []
    const author = m.role === 'user' ? 'You' : m.model ? modelName(m.model) : 'Assistant'
    return [`## ${author}\n\n${body}`]
  })
  return [`# ${chat.title}`, ...sections].join('\n\n') + '\n'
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
