import { describe, expect, it } from 'vitest'
import { claudeToolScope, describeClaudeTool, readsOutside } from './tools'

describe('Claude Code’s tools as pockagent shows them (9.12)', () => {
  it('says what each call does, with paths inside the folder from there', () => {
    const folder = '/dev/app'
    expect(describeClaudeTool('Edit', { file_path: '/dev/app/src/a.ts' }, folder)).toBe('Edit src/a.ts')
    expect(describeClaudeTool('Read', { file_path: '/etc/hosts' }, folder)).toBe('Read /etc/hosts')
    expect(describeClaudeTool('Bash', { command: 'pnpm test\necho done' }, folder)).toBe('Run `pnpm test…`')
    expect(describeClaudeTool('WebFetch', { url: 'https://example.com/docs' }, folder)).toBe('Read example.com/docs')
    expect(describeClaudeTool('mcp__github__create_issue', {}, folder)).toBe('Use create_issue from github')
  })

  it('allows a command by its program, and knows which results come from outside', () => {
    expect(claudeToolScope('Bash', { command: 'git status' })).toBe('git')
    expect(claudeToolScope('Bash', { command: 'NODE_ENV=test pnpm test' })).toBe('pnpm')
    expect(claudeToolScope('Edit', { file_path: 'a' })).toBeUndefined()
    expect(readsOutside('WebFetch')).toBe(true)
    expect(readsOutside('mcp__x__y')).toBe(true)
    expect(readsOutside('Read')).toBe(false)
  })
})
