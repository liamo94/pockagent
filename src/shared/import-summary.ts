import { listOf } from './format'
import type { ImportSummary } from './types'

const count = (n: number, one: string, many = `${one}s`): string =>
  `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`

/**
 * What importing an export adds (11.4), as its dialog says: "412 chats, 2 prompts and 14
 * memories", or null when it adds nothing.
 */
export function whatImportAdds(s: ImportSummary): string | null {
  const parts = [
    s.chats > 0 && count(s.chats, 'chat'),
    s.grown > 0 && `new messages in ${count(s.grown, 'chat')} you have`,
    s.prompts > 0 && count(s.prompts, 'saved prompt'),
    s.personas > 0 && count(s.personas, 'persona'),
    s.projects > 0 && count(s.projects, 'project'),
    s.memories > 0 && count(s.memories, 'memory', 'memories'),
  ].filter((p): p is string => !!p)
  return parts.length > 0 ? listOf(parts) : null
}

/** "9 chats in it are here already, and stay as they are." Null when none are. */
export function alreadyHere(s: ImportSummary): string | null {
  const unchanged = s.alreadyHere - s.grown
  if (unchanged <= 0) return null
  return `${count(unchanged, 'chat')} in it ${unchanged === 1 ? 'is' : 'are'} here already, as ${unchanged === 1 ? 'it is' : 'they are'}.`
}
