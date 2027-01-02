import { handoffApp, type HandoffAppId } from './handoff'
import { settingEntry } from './setting-entries'
import type { ModelRef } from './types'

/** A ⌘K result you can act on with ⌘↩ or →, or the message selected with ⌥↑. */
export type ActionTarget =
  | { kind: 'chat'; id: string }
  | { kind: 'model'; model: ModelRef }
  | { kind: 'prompt'; id: string }
  | { kind: 'message'; id: string }
  /** An app Continue on… can hand the chat to (8.8). */
  | { kind: 'handoff'; id: HandoffAppId }
  /** What you typed, to ask (8.15e). */
  | { kind: 'ask'; text: string }
  /** A setting (8.15f), by its label. */
  | { kind: 'setting'; label: string }

/**
 * The result a row's value names (`chat:<id>`, `model:<provider>/<model>`, `prompt:<id>`), or
 * null for rows without actions, like commands.
 */
export function targetOf(value: string | null | undefined): ActionTarget | null {
  const at = value?.indexOf(':') ?? -1
  if (!value || at < 0) return null
  const kind = value.slice(0, at)
  const id = value.slice(at + 1)
  // A search hit's chat row names its message after an @, for the preview.
  if (kind === 'chat' && id !== 'more') return { kind, id: id.split('@')[0]! }
  if (kind === 'prompt') return { kind, id }
  if (kind === 'handoff' && handoffApp(id)) return { kind, id: id as HandoffAppId }
  if (kind === 'ask' && id) return { kind, text: id }
  if (kind === 'setting' && id) return { kind, label: id }
  // A provider ID has no slash; a model ID can (OpenRouter's `anthropic/claude-…`).
  const slash = id.indexOf('/')
  if (kind === 'model' && slash > 0)
    return { kind, model: { providerId: id.slice(0, slash), modelId: id.slice(slash + 1) } }
  return null
}

/** The row value `targetOf` reads for a model. */
export const modelValue = (model: ModelRef): string => `model:${model.providerId}/${model.modelId}`

/**
 * What ↩ does on the highlighted ⌘K row, for its footer (12.19): "Open chat", "Switch model",
 * "Run". `page` is the list it's in, null at the top level: a chat or model picked in another
 * list (Link chat…, Side by side with…) is chosen for it, not opened.
 */
export function enterLabel(value: string | null | undefined, page: string | null): string | null {
  if (!value) return null
  if (value.startsWith('argument:ask/') || value.startsWith('ask:')) return 'Ask'
  const kind = value.slice(0, value.indexOf(':'))
  switch (kind) {
    case 'command':
    case 'argument':
      return 'Run'
    case 'chat':
      return page === null || page === 'chat' || page === 'running' ? 'Open chat' : 'Choose'
    // A worker on the Running page opens the chat whose reply started it.
    case 'worker':
      return 'Open chat'
    case 'model':
      return page === null || page === 'model' ? 'Switch model' : 'Choose'
    case 'prompt':
      return 'Run prompt'
    // Link folder…'s browser (Liam's list): ↩ goes into a folder; a recent one, or the one you're in, links.
    case 'folder-into':
      return 'Open'
    case 'folder':
    case 'folder-recent':
    case 'folder-here':
      return 'Link'
    case 'handoff':
      return 'Continue there'
    // Find file in folder…: a file opens in your editor, a folder is gone into.
    case 'file':
    case 'file-dir':
    case 'open-in':
    case 'github':
      return 'Open'
    // Switch branch… (Liam).
    case 'branch':
      return 'Switch'
    case 'branch-new':
      return 'Make branch'
    case 'branch-pull':
      return 'Pull'
    // A tool group in Tools in this chat or Tools for this model (12.22).
    case 'tool-group':
      return 'Turn on or off'
    case 'setting': {
      // A switch flips, a choice lists its options, the rest open Settings at the row.
      const entry = settingEntry(value.slice('setting:'.length))
      return entry?.kind === 'switch' ? 'Turn on or off' : entry?.kind === 'choice' ? 'Choose' : 'Show in Settings'
    }
    default:
      return 'Choose'
  }
}

/** The ⌘K lists a word and a colon opens straight from the top level ("model:", "reasoning:"). */
const LIST_WORDS: Record<string, 'choose-model' | 'choose-thinking'> = {
  model: 'choose-model',
  models: 'choose-model',
  thinking: 'choose-thinking',
  reasoning: 'choose-thinking',
}

/**
 * The command whose list `typed` asks for, with what's typed after the colon to search it by: "Model:"
 * opens the model list, "thinking: hi" the thinking levels searched for "hi" (Liam). Null otherwise.
 */
export function listWord(typed: string): { command: 'choose-model' | 'choose-thinking'; rest: string } | null {
  const match = /^\s*([a-z]+)\s*:\s*(.*)$/is.exec(typed)
  const word = match?.[1]!.toLowerCase()
  if (!match || !word || !Object.hasOwn(LIST_WORDS, word)) return null
  return { command: LIST_WORDS[word]!, rest: match[2]! }
}
