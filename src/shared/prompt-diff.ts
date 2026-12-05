import { describeCall, type SentCall } from './requests'
import type { RecordedRequest } from './types'

/**
 * A prompt diff: what changed between a request and the one before it in the same chat. Every
 * request resends the whole chat, so most of it is the same as last time; this shows the part that
 * isn't, and how far the start matches, which is as far as the prompt cache can reach. See
 * docs/concepts/requests.md and docs/concepts/prompt-caching.md.
 */

type Message = SentCall['messages'][number]

export interface DiffRow extends Message {
  /** In both requests, only in this one, or only in the last one. */
  change: 'same' | 'added' | 'removed'
  /** The last of this request's messages that match the last request's, from the start. */
  matchEnds?: true
  /** The last request's breakpoint inside the matching start: the furthest this one can read from the cache. */
  cacheReach?: true
}

export interface PromptDiff {
  /** Both requests' messages in order: this one's, with the last one's removed messages where they were. */
  rows: DiffRow[]
  /** How many messages, from the start, are the same in both. The system prompt counts as one. */
  matching: number
  added: number
  removed: number
  /** Settings that changed, e.g. the longest reply. Tools come before the system prompt, so a change there matches nothing. */
  settings: { key: string; before: unknown; after: unknown }[]
  tools: { added: string[]; removed: string[] }
  /** Each model has its own cache, so a different model reads nothing back. */
  modelChanged: boolean
}

/** What a message says, without its breakpoint: a breakpoint moves every turn, and the cache matches what's said. */
const key = ({ role, parts }: Message): string => JSON.stringify({ role, parts })

export function diffPrompts(previous: RecordedRequest, current: RecordedRequest): PromptDiff {
  const before = describeCall(previous.call)
  const after = describeCall(current.call)
  const a = before.messages.map(key)
  const b = after.messages.map(key)

  let matching = 0
  while (matching < a.length && matching < b.length && a[matching] === b[matching]) matching++
  const reach = before.messages.findLastIndex((m, i) => i < matching && m.breakpoint)

  // The longest run of messages both share, in order (a longest common subsequence), so a message
  // edited halfway up, or compaction swapping old turns for a summary, shows as just that.
  const common = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      common[i]![j] = a[i] === b[j] ? common[i + 1]![j + 1]! + 1 : Math.max(common[i + 1]![j]!, common[i]![j + 1]!)
    }
  }
  const marks = (index: number): Pick<DiffRow, 'matchEnds' | 'cacheReach'> => ({
    ...(index === matching - 1 ? { matchEnds: true as const } : {}),
    ...(index === reach ? { cacheReach: true as const } : {}),
  })
  const rows: DiffRow[] = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      rows.push({ ...after.messages[j]!, change: 'same', ...marks(j) })
      i++
      j++
    } else if (i < a.length && (j === b.length || common[i + 1]![j]! >= common[i]![j + 1]!)) {
      // Without the last request's breakpoint, which says nothing about this one.
      const { role, parts } = before.messages[i]!
      rows.push({ role, parts, change: 'removed' })
      i++
    } else {
      rows.push({ ...after.messages[j]!, change: 'added', ...marks(j) })
      j++
    }
  }

  const settingsBefore = new Map(before.settings)
  const settingsAfter = new Map(after.settings)
  const settings = [...new Set([...settingsBefore.keys(), ...settingsAfter.keys()])]
    .filter((k) => JSON.stringify(settingsBefore.get(k)) !== JSON.stringify(settingsAfter.get(k)))
    .map((k) => ({ key: k, before: settingsBefore.get(k), after: settingsAfter.get(k) }))
  const toolsBefore = before.tools.map((t) => t.name)
  const toolsAfter = after.tools.map((t) => t.name)

  return {
    rows,
    matching,
    added: rows.filter((r) => r.change === 'added').length,
    removed: rows.filter((r) => r.change === 'removed').length,
    settings,
    tools: {
      added: toolsAfter.filter((t) => !toolsBefore.includes(t)),
      removed: toolsBefore.filter((t) => !toolsAfter.includes(t)),
    },
    modelChanged:
      previous.model.providerId !== current.model.providerId || previous.model.modelId !== current.model.modelId,
  }
}
