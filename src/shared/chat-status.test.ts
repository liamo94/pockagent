import { describe, expect, it } from 'vitest'
import { statusLabel, waitingOn } from './chat-status'

describe('statusLabel', () => {
  it('says what a running reply is doing', () => {
    expect(statusLabel({ type: 'replying' })).toBe('Replying…')
    expect(statusLabel({ type: 'replying', activity: { type: 'thinking' } })).toBe('Thinking…')
    expect(statusLabel({ type: 'replying', activity: { type: 'writing' } })).toBe('Writing…')
    expect(statusLabel({ type: 'compacting' })).toBe('Summarising…')
  })

  it("says a tool in its card's words, else by its name", () => {
    const read = { type: 'tool', name: 'read_file', summary: 'Read package.json' } as const
    expect(statusLabel({ type: 'replying', activity: read })).toBe('Read package.json')
    expect(statusLabel({ type: 'replying', activity: { type: 'tool', name: 'run_command' } })).toBe('Using run command')
    const search = { type: 'tool', name: 'web_search', provider: true } as const
    expect(statusLabel({ type: 'replying', activity: search })).toBe('Searching the web')
  })

  it('says what needs you, over what it was doing', () => {
    const run = { type: 'tool', name: 'bash', summary: 'Run rm -rf dist' } as const
    expect(statusLabel({ type: 'replying', needsYou: true, activity: run })).toBe('Needs you: Run rm -rf dist')
    expect(statusLabel({ type: 'replying', needsYou: true, activity: { type: 'writing' } })).toBe('Needs you')
    const lookUp = { type: 'tool', name: 'look_up' } as const
    expect(statusLabel({ type: 'replying', needsYou: true, activity: lookUp })).toBe('Needs you: allow look up')
  })

  it('counts down a wait to retry, over what it was doing', () => {
    const retry = { reason: 'Rate limited', attempt: 1, at: 10_000 }
    const status = { type: 'replying', retry, activity: { type: 'thinking' } } as const
    expect(statusLabel(status, 6_100)).toBe('Rate limited. Retrying in 4s')
    expect(statusLabel(status, 10_000)).toBe('Rate limited. Retrying…')
    // Drawn once, it doesn't count.
    expect(statusLabel(status)).toBe('Rate limited. Retrying…')
  })

  it('says what a reply waits for while commands it left in the background run', () => {
    expect(waitingOn([{ description: 'Run tests' }])).toBe('“Run tests”')
    // A subagent can be one of them, so they're tasks, not commands.
    expect(waitingOn([{ description: 'Run tests' }, { description: 'Review the diff' }])).toBe('2 background tasks')
    // No name: its command line, shortened; neither: what it is.
    expect(waitingOn([{ description: '', command: 'pnpm test' }])).toBe('“pnpm test”')
    expect(waitingOn([{ description: '', command: 'x'.repeat(80) }])).toBe(`“${'x'.repeat(59)}…”`)
    expect(waitingOn([{ description: ' ' }])).toBe('a background task')
    const waiting = { type: 'waiting', on: '“Run tests”', messageId: 'm1' } as const
    expect(statusLabel({ type: 'replying', activity: waiting })).toBe('Waiting for “Run tests” to finish…')
  })
})
