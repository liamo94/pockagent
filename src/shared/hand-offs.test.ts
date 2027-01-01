import { describe, expect, it } from 'vitest'
import { handOffTree, isHandOff, subagentModelName } from './hand-offs'
import type { MessagePart, ToolPart } from './types'

const tool = (toolCallId: string, toolName: string, more: Partial<ToolPart> = {}): ToolPart => ({
  type: 'tool',
  toolCallId,
  toolName,
  input: {},
  state: 'done',
  harness: true,
  ...more,
})

describe('handOffTree', () => {
  it('folds a subagent’s calls under its hand-off, nested ones under theirs', () => {
    const parts: MessagePart[] = [
      { type: 'text', text: 'Looking.' },
      tool('a', 'Agent'),
      tool('r', 'Read', { parent: 'a' }),
      tool('b', 'Agent', { parent: 'a' }),
      tool('g', 'Grep', { parent: 'b' }),
      tool('e', 'Edit'),
    ]
    const { under, folded } = handOffTree(parts)
    expect(under.get('a')).toEqual([2, 3])
    expect(under.get('b')).toEqual([4])
    expect([...folded].sort()).toEqual([2, 3, 4])
  })

  it('leaves a call whose hand-off isn’t in the reply where it is', () => {
    const { folded } = handOffTree([tool('r', 'Read', { parent: 'gone' }), tool('x', 'Bash', { parent: 'x' })])
    expect(folded.size).toBe(0)
  })

  it('keeps out what shows on its own, a card waiting for you', () => {
    const parts: MessagePart[] = [tool('a', 'Agent'), tool('w', 'Write', { parent: 'a', state: 'awaiting-approval' })]
    const { folded } = handOffTree(parts, (p) => p.state === 'awaiting-approval')
    expect(folded.size).toBe(0)
  })

  it('only counts a harness’s Agent call, not a tool of that name on a key', () => {
    expect(isHandOff(tool('a', 'Agent', { harness: undefined }))).toBe(false)
    expect(isHandOff(tool('a', 'Task'))).toBe(true)
  })
})

describe('subagentModelName', () => {
  it('names Claude models as people say them', () => {
    expect(subagentModelName('claude-sonnet-5-5')).toBe('Sonnet 5.5')
    expect(subagentModelName('claude-haiku-4-5-20251001')).toBe('Haiku 4.5')
    expect(subagentModelName('claude-opus-5')).toBe('Opus 5')
    expect(subagentModelName('gpt-5')).toBe('gpt-5')
  })
})
