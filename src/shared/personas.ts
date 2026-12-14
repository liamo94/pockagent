import { availableModel, modelName } from './model-ref'
import { thinkingName } from './reasoning'
import { oneLine } from './format'
import type { Chat, ChatSettings, ModelInfo, ModelRef, Persona } from './types'

/**
 * Personas: a system prompt saved with the model and thinking level it suits, so "a careful code
 * reviewer on the biggest model, thinking hard" is one pick. Picking one copies them into the chat,
 * which remembers the persona for its name. See docs/concepts/prompts.md.
 */

export const findPersona = (personas: Persona[], id: string | null | undefined): Persona | null =>
  (id && personas.find((p) => p.id === id)) || null

/**
 * What picking `persona` changes about a chat: its system prompt always, its model and level when
 * the persona sets them. None takes the persona off and goes back to your custom instructions,
 * keeping the model and level. A model whose provider isn't connected is left out, and named in
 * `missingModel` so you can be told. `models` is every model the connected providers have.
 */
export function personaSettings(
  persona: Persona | null,
  models: ModelInfo[],
): { settings: ChatSettings; missingModel: ModelRef | null } {
  if (!persona) return { settings: { personaId: null, systemPrompt: null }, missingModel: null }
  // The persona's own ref, not a copy, so the UI's selectors return the same object each time.
  const model = persona.model && availableModel(models, persona.model) ? persona.model : null
  return {
    settings: {
      personaId: persona.id,
      systemPrompt: persona.systemPrompt,
      ...(model ? { model } : {}),
      ...(persona.reasoning ? { reasoning: persona.reasoning } : {}),
    },
    missingModel: persona.model && !model ? persona.model : null,
  }
}

/** The settings `change` would replace, as `chat` has them now, so Undo can put them back. */
export function settingsBefore(chat: Required<ChatSettings>, change: ChatSettings): ChatSettings {
  const keys = Object.keys(change) as (keyof ChatSettings)[]
  return Object.fromEntries(keys.map((key) => [key, chat[key]]))
}

/** The settings a chat has now, for settingsBefore. */
export const chatSettings = ({ model, systemPrompt, reasoning, personaId }: Chat): Required<ChatSettings> => ({
  model,
  systemPrompt,
  reasoning,
  personaId,
})

/** One line on what a persona sets, for its row in Settings. */
export function personaSummary(persona: Persona, models: ModelInfo[]): string {
  return [
    persona.model && modelName(models, persona.model),
    persona.reasoning && `Thinking: ${thinkingName(persona.reasoning)}`,
    persona.apps.length > 0 && `For ${persona.apps.map((a) => a.name).join(', ')}`,
    oneLine(persona.systemPrompt) || 'No system prompt yet',
  ]
    .filter(Boolean)
    .join(' · ')
}

/** The persona for new chats started from the app `bundleId` (10.2), or null when none is for it. */
export const personaForApp = (personas: Persona[], bundleId: string | null | undefined): Persona | null =>
  bundleId ? (personas.find((p) => p.apps.some((a) => a.bundleId === bundleId)) ?? null) : null
