import { describe, expect, it } from 'vitest'
import { keptLine, keptLines, whatGoes } from './settled'

describe('keptLine', () => {
  it('says each reason a worktree stays', () => {
    expect(keptLine({ kind: 'changes', files: 2 })).toBe('2 changed files')
    expect(keptLine({ kind: 'commits', commits: 1 })).toBe('1 commit only it has')
    expect(keptLine({ kind: 'stash', stashes: 2 })).toBe('2 stashes')
    expect(keptLine({ kind: 'stopped', what: 'rebase' })).toBe('a rebase stopped part-way')
    expect(keptLine({ kind: 'ignored', paths: ['.env'] })).toBe('.env changed, which git ignores')
    expect(keptLine({ kind: 'ignored', paths: ['.env', 'data'] })).toBe('2 changed files git ignores')
  })

  it('joins them', () => {
    const kept = [
      { kind: 'changes', files: 1 },
      { kind: 'stash', stashes: 1 },
    ] as const
    expect(keptLines({ kept: [...kept] })).toBe('1 changed file, 1 stash')
  })
})

describe('whatGoes', () => {
  it('says what removing a kept worktree takes, and that commits and stashes stay', () => {
    expect(
      whatGoes([
        { kind: 'changes', files: 2 },
        { kind: 'commits', commits: 3 },
        { kind: 'stash', stashes: 1 },
        { kind: 'ignored', paths: ['.env'] },
      ]),
    ).toEqual({ goes: '2 changed files, .env changed, which git ignores', stays: '3 commits only it has, 1 stash' })
  })
})
