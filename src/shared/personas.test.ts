import { describe, expect, it } from 'vitest'
import { chatSettings, findPersona, personaSettings, personaSummary, settingsBefore } from './personas'
import type { Chat, Persona, ProviderInfo } from './types'

const opus = { providerId: 'anthropic', modelId: 'opus' }
const anthropic = {
  id: 'anthropic',
  name: 'Anthropic',
  connected: true,
  models: [{ ...opus, name: 'Claude Opus' }],
} as ProviderInfo

const persona = (patch: Partial<Persona> = {}): Persona =>
  ({ id: 'p1', name: 'Editor', systemPrompt: 'You edit.', model: null, reasoning: null, apps: [], ...patch }) as Persona

describe('personaSettings', () => {
  it('sets the system prompt always, and the model and level when the persona has them', () => {
    expect(personaSettings(persona(), anthropic.models).settings).toEqual({
      personaId: 'p1',
      systemPrompt: 'You edit.',
    })
    expect(personaSettings(persona({ model: opus, reasoning: 'high' }), anthropic.models)).toEqual({
      settings: { personaId: 'p1', systemPrompt: 'You edit.', model: opus, reasoning: 'high' },
      missingModel: null,
    })
  })

  it('keeps the chat’s model when the persona’s isn’t available, and says which', () => {
    // A provider that isn't connected has none.
    expect(personaSettings(persona({ model: opus }), [])).toEqual({
      settings: { personaId: 'p1', systemPrompt: 'You edit.' },
      missingModel: opus,
    })
  })

  it('takes the persona off for none, going back to your custom instructions', () => {
    expect(personaSettings(null, anthropic.models).settings).toEqual({ personaId: null, systemPrompt: null })
  })

  it('hands back the persona’s own model, so a selector sees the same object each time', () => {
    const p = persona({ model: opus })
    expect(personaSettings(p, anthropic.models).settings.model).toBe(p.model)
  })
})

describe('settingsBefore', () => {
  it('keeps only what the change replaces, as the chat has it now', () => {
    const chat = { model: opus, systemPrompt: null, reasoning: 'low', personaId: null } as Chat
    expect(settingsBefore(chatSettings(chat), { personaId: 'p1', systemPrompt: 'You edit.' })).toEqual({
      personaId: null,
      systemPrompt: null,
    })
  })
})

describe('findPersona', () => {
  it('finds one by ID, and none for a missing or deleted one', () => {
    expect(findPersona([persona()], 'p1')?.name).toBe('Editor')
    expect(findPersona([persona()], 'gone')).toBeNull()
    expect(findPersona([persona()], null)).toBeNull()
  })
})

describe('personaSummary', () => {
  it('names the model and level, then the start of the system prompt', () => {
    expect(personaSummary(persona({ model: opus, reasoning: 'high' }), anthropic.models)).toBe(
      'Claude Opus · Thinking: High · You edit.',
    )
    expect(personaSummary(persona({ systemPrompt: '' }), [])).toBe('No system prompt yet')
  })
})
