import { chatLink } from './deep-link'
import { splitMentions, writtenWithChats } from './folders'
import { markdownCodeRanges } from './maths'

/**
 * Chats linked into a message by name (8.4): the `@` menu writes one as `@Its title`, and once the
 * message is sent its text shows that as a link that opens the chat, as the composer did.
 */

/**
 * Characters Markdown may read as more than text (`*`, `[`, `$` for maths, `~` and so on), written
 * as character references, which it always shows as they are. A backslash wouldn't do for
 * brackets: maths reads `\[…\]` as display maths.
 */
const asText = (text: string): string => text.replace(/[!-/:-@[-`{-~]/g, (c) => `&#${c.charCodeAt(0)};`)

/**
 * `markdown` with each `@Its title` of a chat linked into it written as a Markdown link to that
 * chat. Not in code, which shows what you typed.
 */
export function linkChatMentions(markdown: string, chats: { chatId: string; title: string }[]): string {
  if (chats.length === 0) return markdown
  const ids = new Map(chats.map((c) => [c.title, c.chatId]))
  const pieces = splitMentions(markdown, ids.keys(), writtenWithChats(new Set(ids.keys())))
  if (!pieces.some((piece) => piece.mention !== undefined)) return markdown
  const code = markdownCodeRanges(markdown)
  let at = 0
  return pieces
    .map(({ text, mention }) => {
      const start = at
      at += text.length
      if (mention === undefined || code.some(([from, to]) => start >= from && start < to)) return text
      return `[${asText(mention)}](${chatLink(ids.get(mention)!)})`
    })
    .join('')
}

/**
 * Where each chat linked as `@Its title` is in a draft's `text`, so the words of its title aren't
 * read as an `@path` too: `@src/app is broken` is a chat, not `src/app`.
 */
export function chatMentionRanges(text: string, titles: Iterable<string>): [number, number][] {
  const names = new Set(titles)
  if (names.size === 0) return []
  const ranges: [number, number][] = []
  let at = 0
  for (const piece of splitMentions(text, names, writtenWithChats(names))) {
    if (piece.mention !== undefined) ranges.push([at, at + piece.text.length])
    at += piece.text.length
  }
  return ranges
}
