import { describe, expect, it } from 'vitest'
import { canBeProject, isWithin, projectName, projectOf, projectSettings } from './projects'
import { NO_WORKTREES, type ModelInfo, type Persona, type Project } from './types'

const project = (folder: string, patch: Partial<Project> = {}): Project => ({
  id: folder,
  name: folder.split('/').pop()!,
  folder,
  instructions: '',
  notes: [],
  agentFiles: false,
  knowledge: null,
  worktrees: NO_WORKTREES,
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

describe('every linked folder is a project (26 December 2026)', () => {
  it('is called by its settings’ name, or the folder’s', () => {
    expect(projectName('/Users/me/dev/app', null)).toBe('app')
    expect(projectName('/Users/me/dev/app', project('/Users/me/dev/app', { name: 'App' }))).toBe('App')
    // A folder inside a project goes by its own name: it's the folder that's linked.
    expect(projectName('/Users/me/dev/app/site', project('/Users/me/dev/app', { name: 'App' }))).toBe('site')
  })

  it('never makes your home folder, or one it’s in, a project', () => {
    expect(canBeProject('/Users/me/dev/app', '/Users/me')).toBe(true)
    expect(canBeProject('/Users/me', '/Users/me')).toBe(false)
    expect(canBeProject('/Users', '/Users/me')).toBe(false)
    expect(canBeProject('/Users/meg', '/Users/me')).toBe(true)
  })
})
