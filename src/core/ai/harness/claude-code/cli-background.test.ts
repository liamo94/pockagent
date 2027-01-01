import { describe, expect, it } from 'vitest'
import { runsInBackground } from './cli'

describe('what runs in the background', () => {
  it('counts a command that asks to, and a subagent unless it asks not to', () => {
    expect(runsInBackground('Bash', { command: 'pnpm test', run_in_background: true })).toBe(true)
    expect(runsInBackground('Bash', { command: 'pnpm test' })).toBe(false)
    // Claude Code runs a subagent in the background by default (2.1.352).
    expect(runsInBackground('Agent', { prompt: 'Check X.' })).toBe(true)
    expect(runsInBackground('Agent', { prompt: 'Check X.', run_in_background: false })).toBe(false)
    expect(runsInBackground('Task', { prompt: 'Check X.' })).toBe(true)
    expect(runsInBackground('Read', { file_path: 'a.ts' })).toBe(false)
    expect(runsInBackground('Read', null)).toBe(false)
  })
})
