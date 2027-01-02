import type { Chat } from './types'
import { unlisted } from './hand-offs'

/** How long a tag's name can be. A tag is a word or a short phrase, not a note. */
const MOST_CHARS = 40

/**
 * A tag's name from what you typed (11.2): trimmed, spaces run together, without a leading `#`
 * (rows show one), and cut to 40 characters. Null if nothing's left.
 */
export function tagName(typed: string): string | null {
  const name = typed
    .replace(/^[\s#]+/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MOST_CHARS)
    .trim()
  return name || null
}

/** How many tag colours there are: `--tag-0` to `--tag-6` (styles.css). */
export const TAG_COLORS = 7

/**
 * A colour picked from some text, 0 to 6 for `--tag-0` and on: the same text always gets the same
 * one, in every list and on every Mac, without being chosen or stored. Tags and folders use it.
 */
export function colorOf(text: string): number {
  let hash = 0
  for (const char of text) hash = (hash * 31 + char.codePointAt(0)!) >>> 0
  return hash % TAG_COLORS
}

/** A tag's colour, picked from its name (Liam's list); "Tax" and "tax" match. */
export const tagColor = (tag: string): number => colorOf(tag.toLowerCase())

/** Tags are the same whatever their case: "Tax" is "tax". */
export const sameTag = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

export const hasTag = (chat: Pick<Chat, 'tags'>, tag: string): boolean => chat.tags.some((t) => sameTag(t, tag))

/** A chat's tags with `tag` added at the end, unless it has it already. */
export const withTag = (tags: string[], tag: string): string[] =>
  tags.some((t) => sameTag(t, tag)) ? tags : [...tags, tag]

export const withoutTag = (tags: string[], tag: string): string[] => tags.filter((t) => !sameTag(t, tag))

/** A chat's tags with `from` called `to`, where it was, once even if it had both. */
export const renamedTag = (tags: string[], from: string, to: string): string[] =>
  tags.reduce<string[]>((kept, t) => withTag(kept, sameTag(t, from) ? to : t), [])

export interface TagInfo {
  name: string
  /** How many chats have it, archived ones too. */
  chats: number
  /** When the newest of them was last active. */
  at: number
}

/**
 * Every tag your chats have (a tag exists while one does), the most recently used first, spelled
 * as the newest chat has it. Temporary chats are in no list, so theirs don't count.
 */
export function allTags(chats: Chat[]): TagInfo[] {
  const tags = new Map<string, TagInfo>()
  for (const chat of [...chats].sort((a, b) => b.lastActiveAt - a.lastActiveAt)) {
    if (unlisted(chat)) continue
    for (const name of chat.tags) {
      const seen = tags.get(name.toLowerCase())
      if (seen) seen.chats++
      else tags.set(name.toLowerCase(), { name, chats: 1, at: chat.lastActiveAt })
    }
  }
  return [...tags.values()]
}

/** A tag you typed, spelled as the one you have already if it's the same tag. */
export function existingTag(chats: Chat[], name: string): string {
  return allTags(chats).find((t) => sameTag(t.name, name))?.name ?? name
}
