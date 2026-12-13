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
