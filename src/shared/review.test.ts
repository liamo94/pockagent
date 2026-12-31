import { describe, expect, it } from 'vitest'
import { isReviewKind, reviewWay } from './review'

describe('reviewWay', () => {
  it('lets Claude Code run its own three, and Codex its own code review', () => {
    expect(reviewWay('code-review', 'claude-code')).toBe('typed')
    expect(reviewWay('init', 'claude-code')).toBe('typed')
    expect(reviewWay('code-review', 'codex')).toBe('typed')
    expect(reviewWay('security-review', 'codex')).toBe('prompt')
    expect(reviewWay('init', 'codex')).toBe('prompt')
  })

  it('attaches the changes for a model that can’t read the folder', () => {
    expect(reviewWay('code-review', null)).toBe('diff')
    expect(reviewWay('security-review', null)).toBe('diff')
  })

  it('knows its own', () => {
    expect(isReviewKind('code-review')).toBe(true)
    expect(isReviewKind('review')).toBe(false)
  })
})
