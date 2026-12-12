import { handoffApp, type HandoffAppId } from './handoff'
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
