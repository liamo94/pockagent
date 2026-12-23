import { describe, expect, it } from 'vitest'
import { isWithin, projectOf, projectSettings } from './projects'
import type { ModelInfo, Persona, Project } from './types'

const project = (folder: string, patch: Partial<Project> = {}): Project => ({
  id: folder,
  name: folder.split('/').pop()!,
  folder,
  instructions: '',
  notes: [],
  agentFiles: false,
  knowledge: null,
  model: null,
  reasoning: null,
  personaId: null,
  createdAt: 0,
  updatedAt: 0,
  deletedAt: null,
  ...patch,
})

describe('projects', () => {
  it('puts a chat in the closest project around its folder', () => {
    const dev = project('/u/dev')
    const app = project('/u/dev/app')
    expect(projectOf('/u/dev/app/src', [dev, app])).toBe(app)
    expect(projectOf('/u/dev/other', [app, dev])).toBe(dev)
    expect(projectOf('/u/dev', [app, dev])).toBe(dev)
    expect(projectOf('/u/developer', [dev])).toBeNull()
    expect(projectOf(null, [dev])).toBeNull()
    expect(isWithin('/u/dev/x', '/u/dev/')).toBe(true)
  })

  it('starts a new chat with its persona, then its own model and level', () => {
    const sonnet: ModelInfo = { providerId: 'anthropic', modelId: 'sonnet', name: 'Sonnet' }
    const opus: ModelInfo = { providerId: 'anthropic~work', modelId: 'opus', name: 'Opus' }
    const persona = {
      id: 'p',
      name: 'Reviewer',
      systemPrompt: 'Review carefully.',
      model: sonnet,
      reasoning: 'low',
    } as unknown as Persona
    const work = project('/u/work', { personaId: 'p', model: opus, reasoning: 'high' })
    expect(projectSettings(work, [persona], [sonnet, opus])).toEqual({
      settings: { personaId: 'p', systemPrompt: 'Review carefully.', model: opus, reasoning: 'high' },
      missingModel: null,
    })
    expect(projectSettings(work, [], [sonnet])).toEqual({
      settings: { reasoning: 'high' },
      missingModel: { providerId: 'anthropic~work', modelId: 'opus', name: 'Opus' },
    })
  })
})
