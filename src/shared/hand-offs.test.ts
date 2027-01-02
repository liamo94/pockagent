import { describe, expect, it } from 'vitest'
import { handOffTree, isHandOff, runningHandOffs, subagentModelName } from './hand-offs'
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

describe('runningHandOffs', () => {
  it('lists the workers still running or waiting their turn, with Claude Code’s in the background', () => {
    const parts: MessagePart[] = [
      tool('w1', 'hand_off', {
        harness: undefined,
        summary: 'Hand off: A',
        subagent: { state: 'running', model: 'Haiku' },
      }),
      tool('w2', 'hand_off', { harness: undefined, summary: 'Hand off: B', subagent: { state: 'queued' } }),
      tool('w3', 'hand_off', { harness: undefined, subagent: { state: 'completed' } }),
      // Claude Code's: its call came back (done), and it carries on in the background.
      tool('a1', 'Agent', { summary: 'Hand off: C', subagent: { background: true } }),
      tool('a2', 'Agent', { state: 'running' }),
      tool('a3', 'Agent', { subagent: { background: true, state: 'stopped' } }),
      // A worker's own call, and a tool that starts nothing.
      tool('r', 'Agent', { parent: 'w1', state: 'running' }),
      tool('b', 'Bash', { state: 'running' }),
    ]
    expect(runningHandOffs(parts)).toEqual([
      { toolCallId: 'w1', task: 'Hand off: A', subagent: { state: 'running', model: 'Haiku' } },
      { toolCallId: 'w2', task: 'Hand off: B', subagent: { state: 'queued' } },
      { toolCallId: 'a1', task: 'Hand off: C', subagent: { background: true } },
      { toolCallId: 'a2', task: 'Hand off', subagent: {} },
    ])
  })
})
