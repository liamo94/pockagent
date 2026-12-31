import { describe, expect, it } from 'vitest'
import { describeChanges, reviewPrompt } from './review'

describe('review prompts', () => {
  it('says what to look at, and where it is', () => {
    expect(describeChanges({ type: 'uncommitted' }, 'changes.diff')).toBe(
      'the changes not committed yet in this project, attached as changes.diff',
    )
    expect(describeChanges({ type: 'branch', branch: 'fix-dates', base: 'origin/main' })).toBe(
      'the commits on fix-dates since it left origin/main (read them with git)',
    )
  })

  it('fills in the changes, with what you typed after the command', () => {
    const prompt = reviewPrompt('code-review', ' the parser ', 'the changes not committed yet in this project')
    expect(prompt).toMatch(/^Review these changes for bugs: the changes not committed yet in this project\. /)
    expect(prompt).not.toContain('{changes}')
    expect(prompt.endsWith('\n\nAlso: the parser')).toBe(true)
    expect(reviewPrompt('security-review', '', 'x')).toMatch(/^Do a security review of these changes: x\./)
    expect(reviewPrompt('init', '')).toMatch(/AGENTS\.md/)
  })
})
