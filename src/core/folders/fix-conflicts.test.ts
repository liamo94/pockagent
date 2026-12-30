import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { UpdateDone } from '@shared/git'
import {
  conflictMessage,
  conflictStory,
  decisionsIn,
  fixConflicts,
  type ConflictRound,
  type RoundReply,
} from './fix-conflicts'
import { stoppedAt } from './rebase-conflicts'
import { updateBranch } from './update-branch'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const temp = (name: string): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), `fix-${name}-`)))
  made.push(dir)
  return dir
}
const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()

function clone(origin: string): string {
  const dir = temp('clone')
  git(dir, 'clone', '-q', origin, '.')
  git(dir, 'config', 'user.email', 't@example.com')
  git(dir, 'config', 'user.name', 'T')
  // No gc in the background: its rerere lock fails the test's own continue.
  git(dir, 'config', 'gc.auto', '0')
  git(dir, 'config', 'rerere.enabled', 'false')
  return dir
}

function commit(dir: string, file: string, text: string | null, message = `Change ${file}`): void {
  if (text === null) unlinkSync(join(dir, file))
  else writeFileSync(join(dir, file), text)
  git(dir, 'add', '-A')
  git(dir, 'commit', '-qm', message)
}

/**
 * A pushed `feature` of two commits, each conflicting with what someone else pushed to main since:
 * the first changes a.txt's line, the second deletes d.txt, which main changed.
 */
function conflicting(): { origin: string; dir: string } {
  const origin = temp('origin')
  git(origin, 'init', '-q', '--bare', '-b', 'main')
  const dir = clone(origin)
  git(dir, 'switch', '-qc', 'main')
  writeFileSync(join(dir, 'd.txt'), 'kept\n')
  commit(dir, 'a.txt', 'one\n', 'First')
  git(dir, 'push', '-q', '-u', 'origin', 'main')
  git(dir, 'remote', 'set-head', 'origin', 'main')
  git(dir, 'switch', '-qc', 'feature')
  commit(dir, 'a.txt', 'feature\n', 'Feature’s a')
  commit(dir, 'd.txt', null, 'Feature deletes d')
  git(dir, 'push', '-q', '-u', 'origin', 'feature')
  const other = clone(origin)
  commit(other, 'a.txt', 'main\n', 'Main’s a')
  commit(other, 'd.txt', 'changed on main\n', 'Main changes d')
  git(other, 'push', '-q', 'origin', 'main')
  return { origin, dir }
}

/** An agent that resolves as told: what to write in each file, and its reply. */
function agent(dir: string, each: (round: ConflictRound) => { write?: Record<string, string>; say?: string }) {
  const rounds: ConflictRound[] = []
  const ask = async (round: ConflictRound): Promise<RoundReply> => {
    rounds.push(round)
    const { write = {}, say = 'Done.' } = each(round)
    for (const [path, text] of Object.entries(write)) writeFileSync(join(dir, path), text)
    return { status: 'complete', text: say }
  }
  return { rounds, ask }
}

describe('fixConflicts (15.9)', () => {
  it('fixes each commit that conflicts in its own round, then Update branch pushes', async () => {
    const { origin, dir } = conflicting()
    const { rounds, ask } = agent(dir, ({ round }) =>
      round === 1
        ? { write: { 'a.txt': 'main and feature\n' } }
        : { say: 'It goes, as the branch meant.\n\nDelete: d.txt' },
    )
    const result = await updateBranch(dir, null, { fix: (top) => fixConflicts(top, { ask }) })
    expect(result.state).toBe('updated')
    const done = (result as { done: UpdateDone }).done
    expect(done).toMatchObject({ replayed: 2, pushed: true, fixed: { rounds: 2, files: ['a.txt', 'd.txt'] } })
    expect(rounds.map((r) => [r.at.step, r.files])).toEqual([
      [1, [{ path: 'a.txt', kind: 'both-changed', binary: false }]],
      [2, [{ path: 'd.txt', kind: 'deleted-by-branch', binary: false }]],
    ])
    expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('main and feature\n')
    expect(existsSync(join(dir, 'd.txt'))).toBe(false)
    expect(git(origin, 'rev-parse', 'refs/heads/feature')).toBe(done.after)
  })

  it('puts everything back when the agent leaves markers, saying so', async () => {
    const { origin, dir } = conflicting()
    const before = git(dir, 'rev-parse', 'HEAD')
    const { ask } = agent(dir, () => ({}))
    const result = await updateBranch(dir, null, { fix: (top) => fixConflicts(top, { ask }) })
    expect(result).toMatchObject({ state: 'conflicts', files: ['a.txt'], rounds: 1 })
    expect((result as { stopped: string }).stopped).toBe('a.txt still has conflict markers.')
    expect(await stoppedAt(dir)).toBeNull()
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(before)
    expect(git(origin, 'rev-parse', 'refs/heads/feature')).toBe(before)
  })

  // Two rebases with fixes: past five seconds on GitHub's Mac runners.
  it(
    'stops when the agent edits a file that didn’t conflict, or doesn’t decide a deleted one',
    { timeout: 20_000 },
    async () => {
      const { dir } = conflicting()
      writeFileSync(join(dir, 'mine.txt'), 'yours, not tracked\n')
      const further = agent(dir, () => ({ write: { 'a.txt': 'both\n', 'b.txt': 'extra\n' } }))
      expect(await updateBranch(dir, null, { fix: (top) => fixConflicts(top, { ask: further.ask }) })).toMatchObject({
        stopped: 'The agent changed b.txt as well, which didn’t conflict.',
      })
      rmSync(join(dir, 'b.txt'))
      const silent = agent(dir, ({ round }) => (round === 1 ? { write: { 'a.txt': 'both\n' } } : {}))
      expect(await updateBranch(dir, null, { fix: (top) => fixConflicts(top, { ask: silent.ask }) })).toMatchObject({
        stopped: 'The agent didn’t say whether to keep or delete d.txt.',
        rounds: 2,
      })
      expect(readFileSync(join(dir, 'mine.txt'), 'utf8')).toBe('yours, not tracked\n')
    },
  )

  it('stops when the rebase moved under it, a reply was stopped, or rounds ran out', async () => {
    const { dir } = conflicting()
    const moved = async (): Promise<RoundReply> => {
      writeFileSync(join(dir, 'a.txt'), 'both\n')
      git(dir, 'add', 'a.txt')
      // It stops again at the next commit, which git says by failing.
      expect(() => git(dir, '-c', 'core.editor=true', 'rebase', '--continue')).toThrow()
      return { status: 'complete', text: '' }
    }
    expect(await updateBranch(dir, null, { fix: (top) => fixConflicts(top, { ask: moved }) })).toMatchObject({
      stopped: 'The rebase moved while the agent worked, so pockagent stopped rather than guess.',
    })
    const stopped = async (): Promise<RoundReply> => ({ status: 'stopped', text: '' })
    expect(await updateBranch(dir, null, { fix: (top) => fixConflicts(top, { ask: stopped }) })).toMatchObject({
      stopped: 'The reply was stopped.',
    })
    const { ask } = agent(dir, () => ({ write: { 'a.txt': 'both\n' } }))
    expect(await updateBranch(dir, null, { fix: (top) => fixConflicts(top, { ask, maxRounds: 1 }) })).toMatchObject({
      stopped: 'Still conflicting after 1 rounds, at “Feature deletes d”.',
    })
    expect(await stoppedAt(dir)).toBeNull()
  })

  it('stops at a link in conflict without asking, as editing it writes where it points (final review)', async () => {
    const origin = temp('origin')
    git(origin, 'init', '-q', '--bare', '-b', 'main')
    const dir = clone(origin)
    git(dir, 'switch', '-qc', 'main')
    symlinkSync('a.txt', join(dir, 'link'))
    commit(dir, 'a.txt', 'one\n', 'First')
    git(dir, 'push', '-q', '-u', 'origin', 'main')
    git(dir, 'remote', 'set-head', 'origin', 'main')
    git(dir, 'switch', '-qc', 'feature')
    unlinkSync(join(dir, 'link'))
    symlinkSync('../../../.zshrc', join(dir, 'link'))
    commit(dir, 'b.txt', 'b\n', 'Feature’s link')
    git(dir, 'push', '-q', '-u', 'origin', 'feature')
    const other = clone(origin)
    unlinkSync(join(other, 'link'))
    symlinkSync('c.txt', join(other, 'link'))
    commit(other, 'c.txt', 'c\n', 'Main’s link')
    git(other, 'push', '-q', 'origin', 'main')
    const { ask, rounds } = agent(dir, () => ({}))
    expect(await updateBranch(dir, null, { fix: (top) => fixConflicts(top, { ask }) })).toMatchObject({
      state: 'conflicts',
      stopped: 'link is a link, so the agent can’t merge it. Resolve it in a terminal.',
    })
    expect(rounds).toEqual([])
  })

  it('reads keep and delete answers however they’re dressed', () => {
    const answers = decisionsIn('Done.\n\n- **Keep:** `src/a.ts`\nDelete: old/b.ts\nkeep: c d.txt\n')
    expect([...answers]).toEqual([
      ['src/a.ts', 'keep'],
      ['old/b.ts', 'delete'],
      ['c d.txt', 'keep'],
    ])
  })

  it('tells the agent the commit, the files and the rules, the story once, as a page', async () => {
    const { dir } = conflicting()
    let page = ''
    let text = ''
    const ask = async (round: ConflictRound): Promise<RoundReply> => {
      text = conflictMessage(round, { branch: 'feature', base: 'main' })
      page = await conflictStory(dir, { ...round, base: 'main', about: 'Makes a.txt say feature.' })
      return { status: 'stopped', text: '' }
    }
    await updateBranch(dir, null, { fix: (top) => fixConflicts(top, { ask }) })
    expect(text).toContain('commit "Feature’s a" (1 of 2)')
    expect(text).toContain('- `a.txt`: changed on both sides')
    expect(text).toContain('you can’t run commands')
    // Its reply is read only after the push (Review 3): it decides, and doesn't ask first.
    expect(text).toContain('Nobody reads your reply until pockagent has finished and pushed')
    expect(text).not.toContain('Keep: <path>')
    expect(page).toContain('## The pull request\n\nMakes a.txt say feature.')
    expect(page).toMatch(/## main's commits since this branch left it\n\n- \w+ Main changes d\n- \w+ Main’s a/)
    expect(page).toMatch(/### Those that changed `a.txt`\n\n- \w+ Main’s a$/)
    const later = conflictMessage(
      {
        round: 2,
        at: { step: 2, steps: 2, subject: 'Feature deletes d' } as ConflictRound['at'],
        files: [{ path: 'd.txt', kind: 'deleted-by-branch', binary: false }],
      },
      { branch: 'feature', base: 'main' },
    )
    expect(later).toContain('stopped again, at "Feature deletes d" (2 of 2)')
    expect(later).toContain('"Keep: <path>" or "Delete: <path>"')
  })
})
