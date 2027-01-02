import { describe, expect, it } from 'vitest'
import { claudeToolScope, describeClaudeTool, readsOutside } from './tools'

describe('Claude Code’s tools as pockagent shows them (9.12)', () => {
  it('says what each call does, with paths inside the folder from there', () => {
    const folder = '/dev/app'
    expect(describeClaudeTool('Edit', { file_path: '/dev/app/src/a.ts' }, folder)).toBe('Edit src/a.ts')
    expect(describeClaudeTool('Read', { file_path: '/etc/hosts' }, folder)).toBe('Read /etc/hosts')
    expect(describeClaudeTool('Bash', { command: 'pnpm test\necho done' }, folder)).toBe('Run `pnpm test…`')
    // Ours, as its row reads in a chat on your keys.
    expect(describeClaudeTool('hand_off', { task: 'Count files', brief: 'Count them.' }, folder)).toBe(
      'Hand off: Count files',
    )
    expect(describeClaudeTool('WebFetch', { url: 'https://example.com/docs' }, folder)).toBe('Read example.com/docs')
    expect(describeClaudeTool('mcp__github__create_issue', {}, folder)).toBe('Use create_issue from github')
  })

  it('allows a command by its program, and knows which results come from outside', () => {
    expect(claudeToolScope('Bash', { command: 'git status' })).toBe('git')
    expect(claudeToolScope('Bash', { command: 'NODE_ENV=test pnpm test' })).toBe('pnpm')
    // Its output read through a pager-like filter is still the command.
    expect(claudeToolScope('Bash', { command: 'pnpm vitest run a.test.ts 2>&1 | tail -20' })).toBe('pnpm')
    // One that chains others is allowed only as written (seen live: `grep …; sed -i …`).
    const chained = "grep -rl wordCount src; sed -i '' 's/a/b/g' src/a.ts"
    expect(claudeToolScope('Bash', { command: chained })).toBe(chained)
    expect(claudeToolScope('Bash', { command: 'git log | sh' })).toBe('git log | sh')
    expect(claudeToolScope('Bash', { command: 'echo hi > a.txt' })).toBe('echo hi > a.txt')
    // A program that runs another, or a reader that writes, is allowed only as written too.
    for (const command of ['env FOO=1 make', 'xargs rm', '/usr/bin/timeout 5 node a.js', 'bash -c "ls"']) {
      expect(claudeToolScope('Bash', { command })).toBe(command)
    }
    expect(claudeToolScope('Bash', { command: 'cat a | sort -o ~/.zshrc' })).toBe('cat a | sort -o ~/.zshrc')
    expect(claudeToolScope('Bash', { command: 'cat a | uniq - out.txt' })).toBe('cat a | uniq - out.txt')
    expect(claudeToolScope('Bash', { command: 'cat a | sort -n | uniq -c' })).toBe('cat')
    expect(claudeToolScope('Edit', { file_path: 'a' })).toBeUndefined()
    expect(readsOutside('WebFetch')).toBe(true)
    expect(readsOutside('mcp__x__y')).toBe(true)
    expect(readsOutside('Read')).toBe(false)
  })

  it('counts a command that fetches from GitHub or the web as text from outside (end review of Phase 15)', () => {
    for (const command of ['gh pr view 5', 'curl https://x', 'ls && wget x', '(gh api /x)']) {
      expect(readsOutside('Bash', { command })).toBe(true)
      expect(readsOutside('shell', { command })).toBe(true)
    }
    for (const command of ['ghost', 'echo curl-less', 'git status', 'ls'])
      expect(readsOutside('Bash', { command })).toBe(false)
    // Only commands: another tool's input that says curl isn't one.
    expect(readsOutside('Read', { command: 'curl x' })).toBe(false)
  })
})
