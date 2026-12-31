import { describe, expect, it } from 'vitest'
import { slashItems, slashQuery } from './slash-commands'
import type { SavedPrompt } from './types'

const prompt = (name: string, text = ''): SavedPrompt => ({ name, text }) as SavedPrompt

describe('slashQuery', () => {
  it('opens on a slash and one word at the start of the message', () => {
    expect(slashQuery('/')).toBe('')
    expect(slashQuery('/cod')).toBe('cod')
  })

  it('stays shut once there’s more than one word, or the slash is later on', () => {
    expect(slashQuery('/code review')).toBeNull()
    expect(slashQuery('see src/core')).toBeNull()
    expect(slashQuery(' /model')).toBeNull()
    expect(slashQuery('')).toBeNull()
  })
})

describe('slashItems', () => {
  const prompts = [prompt('Code review', 'Review this\ncode.'), prompt('Explain')]

  it('lists the built-ins, then your prompts, until you type', () => {
    expect(slashItems(prompts, '').map((i) => i.name)).toEqual([
      'model',
      'shape',
      'new',
      'system',
      'mcp',
      'clear',
      'Code review',
      'Explain',
    ])
    expect(slashItems(prompts, '')[6]!.title).toBe('Review this code.')
  })

  it('matches prompts by name, with or without the spaces', () => {
    expect(slashItems(prompts, 'code').map((i) => i.name)).toEqual(['Code review'])
    expect(slashItems(prompts, 'codereview').map((i) => i.name)).toEqual(['Code review'])
    expect(slashItems(prompts, 'mod').map((i) => i.name)).toEqual(['model'])
    expect(slashItems(prompts, 'zzz')).toEqual([])
  })
})

describe('Claude Code’s own commands in the menu', () => {
  it('lists them after the rest, leaving one a plugin of ours has the name of', () => {
    const plugin = { name: 'init', description: 'Ours', body: 'x', slash: 'init', plugin: 'mine' }
    const harness = [
      { name: 'init', description: 'Write a CLAUDE.md' },
      { name: 'code-review', description: 'Review the code', argumentHint: '[files]' },
    ]
    const items = slashItems([], 'code', [], [plugin], harness)
    expect(items.map((i) => [i.kind, i.name])).toEqual([['harness', 'code-review']])
    expect(slashItems([], 'init', [], [plugin], harness).map((i) => i.kind)).toEqual(['command'])
  })

  it('lists skills last, above a command only when they match better', () => {
    const skill = { id: 'pockagent:tidy', name: 'tidy', description: 'Tidy up' }
    const harness = [{ name: 'tidy-up', description: 'Claude Code’s', argumentHint: '' }]
    expect(slashItems([prompt('Tidy notes')], '', [skill], [], harness).map((i) => i.kind)).toEqual([
      ...Array(6).fill('builtin'),
      'prompt',
      'harness',
      'skill',
    ])
    // A tie goes to the command; one that matches worse goes below.
    expect(slashItems([], 'tidy', [skill], [], harness).map((i) => i.name)).toEqual(['tidy-up', 'tidy'])
    const worse = [{ name: 'notes-tidy', description: '', argumentHint: '' }]
    expect(slashItems([], 'tidy', [skill], [], worse).map((i) => i.name)).toEqual(['tidy', 'notes-tidy'])
  })

  it('leaves out the skills and plugin commands Claude Code lists, which are there as pockagent’s', () => {
    const skill = { id: 'claude-code:tidy', name: 'tidy', description: 'Tidy up' }
    const plugin = { name: 'ship', description: 'Ship it', body: 'x', slash: 'ship', plugin: 'release' }
    const harness = [
      { name: 'tidy', description: 'Tidy up' },
      { name: 'release:ship', description: 'Ship it' },
      { name: 'init', description: 'Write a CLAUDE.md' },
    ]
    expect(
      slashItems([], '', [skill], [plugin], harness).flatMap((i) => (i.kind === 'harness' ? [i.name] : [])),
    ).toEqual(['init'])
  })
})
