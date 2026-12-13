import { oneLine } from './format'
import { fuzzySort } from './fuzzy'
import type { SavedPrompt } from './types'

/**
 * The `/` menu in the composer: a few built-in commands and your saved prompts. It opens while
 * your message is a `/` and one word, so a path or a URL later in a message never opens it.
 */

export type SlashBuiltinId = 'model' | 'shape' | 'new' | 'system' | 'mcp' | 'clear'

export const SLASH_BUILTINS: { id: SlashBuiltinId; title: string }[] = [
  { id: 'model', title: 'Choose model…' },
  { id: 'shape', title: 'Reply shape…' },
  { id: 'new', title: 'New chat' },
  { id: 'system', title: 'System prompt…' },
  { id: 'mcp', title: 'MCP servers…' },
  { id: 'clear', title: 'Clear the composer' },
]

export type SlashItem =
  | { kind: 'builtin'; id: SlashBuiltinId; name: string; title: string }
  | { kind: 'prompt'; prompt: SavedPrompt; name: string; title: string }

/** What you've typed after the `/`, or null when the menu shouldn't show. */
export function slashQuery(text: string): string | null {
  const match = /^\/(\S*)$/.exec(text)
  return match ? match[1]! : null
}

/** The menu for `query`, best match first: the built-ins, then your prompts, until you type. */
export function slashItems(prompts: SavedPrompt[], query: string): SlashItem[] {
  const items: SlashItem[] = [
    ...SLASH_BUILTINS.map((b) => ({ kind: 'builtin' as const, id: b.id, name: b.id, title: b.title })),
    ...prompts.map((prompt) => ({
      kind: 'prompt' as const,
      prompt,
      name: prompt.name,
      title: oneLine(prompt.text) || 'No text',
    })),
  ]
  // Typed words can run together after a slash (`/codereview`), so match the name without spaces too.
  return fuzzySort(items, query, (item) => `${item.name} ${item.name.replace(/\s+/g, '')}`)
}
