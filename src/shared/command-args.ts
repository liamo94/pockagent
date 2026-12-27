import type { ModelInfo } from './types'

/**
 * Typed arguments in ⌘K (8.15e): commands that take the rest of what you type as their input.
 * Tab on one makes it a chip in the search box, with the box for its input; typing its name and
 * a space does the same in one go ("rename Tax notes").
 */
export type ArgumentCommand =
  'rename-chat' | 'remember' | 'pin-note' | 'attach-page' | 'link-folder' | 'background-task'

/** Each one's chip, and the words that start it when typed, longest first. */
export const ARGUMENT_COMMANDS: Record<ArgumentCommand, { chip: string; words: string[] }> = {
  'rename-chat': { chip: 'Rename chat', words: ['rename chat to', 'rename chat', 'rename to', 'rename'] },
  remember: { chip: 'Remember', words: ['remember that', 'remember'] },
  'pin-note': { chip: 'Pin note', words: ['pin a note', 'pin note', 'pin'] },
  'attach-page': { chip: 'Attach page', words: ['attach page', 'attach'] },
  'link-folder': { chip: 'Link project', words: ['link project', 'link folder', 'cd'] },
  'background-task': { chip: 'In the background', words: ['do in the background', 'in the background', 'background'] },
}

export const isArgumentCommand = (id: string): id is ArgumentCommand => id in ARGUMENT_COMMANDS

/**
 * What you typed after a command's name and a space, or null when the search doesn't start with
 * one. `names` are what ⌘K calls the other commands it lists, and their aliases: typing one of
 * those is that command, so "pin window" is Pin window, not a note saying "window".
 */
export function typedArgument(query: string, names: string[] = []): { id: ArgumentCommand; text: string } | null {
  const lower = query.trimStart().toLowerCase()
  // Still typing a command's name ("rename ch" on the way to "rename chat"): not an argument yet.
  const all = [...Object.values(ARGUMENT_COMMANDS).flatMap((c) => c.words), ...names.map((n) => n.toLowerCase())]
  if (all.some((word) => word.startsWith(lower.trimEnd()))) return null
  let best: { id: ArgumentCommand; word: string } | null = null
  for (const [id, { words }] of Object.entries(ARGUMENT_COMMANDS) as [ArgumentCommand, { words: string[] }][]) {
    for (const word of words) {
      if (lower.startsWith(`${word} `) && (!best || word.length > best.word.length)) best = { id, word }
    }
  }
  if (!best) return null
  const text = query.trimStart().slice(best.word.length).trim()
  return text ? { id: best.id, text } : null
}

/**
 * "ask haiku what's a monad": the model the word after "ask" names, and the question after it, or
 * null. A model is named by a word of its name or ID ("haiku", "gpt-5"); with several, the one
 * `rank` puts first (your ⌘K picks), else the first listed.
 */
export function typedAsk(
  query: string,
  models: ModelInfo[],
  rank: (model: ModelInfo) => number = () => 0,
): { model: ModelInfo; text: string } | null {
  const split = splitAsk(query)
  if (!split) return null
  const word = split.word.toLowerCase()
  const named = models.filter(
    (m) =>
      m.name
        .toLowerCase()
        .split(/[\s·]+/)
        .includes(word) || m.modelId.toLowerCase().startsWith(word),
  )
  if (named.length === 0) return null
  const model = named.reduce((best, m) => (rank(m) > rank(best) ? m : best))
  return { model, text: split.text }
}

/** "ask <word> <question>", split, or null. */
export function splitAsk(query: string): { word: string; text: string } | null {
  const match = /^\s*ask\s+(\S+)\s+(.+)$/is.exec(query)
  return match ? { word: match[1]!, text: match[2]!.trim() } : null
}
