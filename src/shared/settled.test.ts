import { describe, expect, it } from 'vitest'
import { keptLine, keptLines } from './settled'

describe('keptLine', () => {
  it('says each reason a worktree stays', () => {
    expect(keptLine({ kind: 'changes', files: 2 })).toBe('2 changed files')
    expect(keptLine({ kind: 'commits', commits: 1 })).toBe('1 commit only it has')
    expect(keptLine({ kind: 'stash', stashes: 2 })).toBe('2 stashes')
    expect(keptLine({ kind: 'stopped', what: 'rebase' })).toBe('a rebase stopped part-way')
    expect(keptLine({ kind: 'ignored', paths: ['.env'] })).toBe('.env, ignored by git, changed in it')
    expect(keptLine({ kind: 'ignored', paths: ['.env', 'data'] })).toBe('2 files ignored by git changed in it')
  })

  it('joins them', () => {
    const kept = [
      { kind: 'changes', files: 1 },
      { kind: 'stash', stashes: 1 },
    ] as const
    expect(keptLines({ kept: [...kept] })).toBe('1 changed file, 1 stash')
  })
})
