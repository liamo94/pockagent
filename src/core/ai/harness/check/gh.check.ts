import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { askGh, branchPullRequests, pullRequestChecks } from '../../../folders/github'
import { mergeGitHub, pushedFrom } from '../../../folders/merge-github'
import { readPullRequest } from '../../../folders/pull-request-read'
import { gitVersion } from '../../../folders/run-git'

/**
 * The check for GitHub's `gh` and git (end-of-phase review of Phase 15): Phase 15's watchers read
 * `gh`'s JSON fields and some of what it and git say in words, which an upgrade could change
 * without a word. It asks GitHub only to read, about pockagent's own public repo and a pull request
 * that merged long ago (#610), and makes its git repos in a scratch folder. Skipped without `gh`,
 * or with `gh` signed out. Run with `pnpm harness:check`. See docs/harness-check.md.
 */

const REPO = 'liamo94/pockagent'
/** A merged pull request of pockagent's, with its required checks run: Review 3 of Phase 15. */
const MERGED = 610
const MERGED_BRANCH = 'review-3'
/** This checkout, which is pockagent's. */
const HERE = resolve(__dirname, '../../../../..')

/** The `gh` your login shell finds, as pockagent finds it (main's `findCommand`). */
const gh = (() => {
  try {
    const said = execFileSync(process.env.SHELL || '/bin/zsh', ['-ilc', 'command -v gh'], {
      encoding: 'utf8',
      timeout: 10_000,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    return said.trim().split('\n').pop()?.trim() || null
  } catch {
    return null
  }
})()
const signedIn =
  !!gh &&
  (() => {
    try {
      execFileSync(gh, ['auth', 'status'], { stdio: 'ignore', timeout: 15_000 })
      return true
    } catch {
      return false
    }
  })()
const made: string[] = []
const scratch = (): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'pockagent-gh-check-')))
  made.push(dir)
  return dir
}
const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.email=check@example.com', '-c', 'user.name=Check', ...args], {
    cwd,
    encoding: 'utf8',
  }).trim()

afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

describe('git', () => {
  it('is new enough for Update branch (2.38) and Bring back (2.40)', async () => {
    const version = await gitVersion()
    console.log(`git ${version?.join('.')}`)
    expect(version).not.toBeNull()
    expect(version![0] > 2 || version![1] >= 40).toBe(true)
  })

  it('logs a push in the remote branch’s reflog as "update by push", and the commit in HEAD’s', async () => {
    const dir = scratch()
    git(dir, 'init', '-q', '--bare', '-b', 'main', 'remote.git')
    execFileSync('git', ['clone', '-q', join(dir, 'remote.git'), 'here'], { cwd: dir, stdio: 'ignore' })
    const here = join(dir, 'here')
    git(here, 'commit', '-q', '--allow-empty', '-m', 'One')
    git(here, 'push', '-q', 'origin', 'main')
    const sha = git(here, 'rev-parse', 'HEAD')
    expect(git(here, 'reflog', 'show', '--format=%gs', 'refs/remotes/origin/main', '--')).toMatch(/^update by push/)
    expect(await pushedFrom(here, 'main', sha)).toBe('pushed')
  })
})

describe.skipIf(!signedIn)('gh', () => {
  it('says its version', () => {
    console.log(execFileSync(gh!, ['--version'], { encoding: 'utf8' }).split('\n')[0])
  })

  it('lists a branch’s pull requests with the fields the merged watch reads', async () => {
    const answer = await branchPullRequests(HERE, gh!, MERGED_BRANCH)
    expect(answer.ok).toBe(true)
    if (!answer.ok) return
    const pr = answer.value.find((p) => p.number === MERGED)
    expect(pr).toMatchObject({ state: 'MERGED', url: expect.stringContaining(`/pull/${MERGED}`) })
    expect(pr!.head).toMatch(/^[0-9a-f]{40}$/)
  })

  it('gives checks with the buckets the chip reads, the required ones marked', async () => {
    const answer = await pullRequestChecks(HERE, gh!, MERGED, REPO)
    expect(answer.ok).toBe(true)
    if (!answer.ok) return
    expect(answer.value.length).toBeGreaterThan(0)
    for (const check of answer.value) expect(['pass', 'fail', 'pending', 'skipping', 'cancel']).toContain(check.bucket)
    // Checks (Linux) and Changelog are required on pockagent's main.
    expect(answer.value.filter((c) => c.required).map((c) => c.name)).toEqual(
      expect.arrayContaining(['Checks (Linux)', 'Changelog']),
    )
  })

  it('views a pull request with the fields the merge watcher reads', async () => {
    const answer = await mergeGitHub(async () => gh).view(HERE, REPO, MERGED)
    expect(answer.ok).toBe(true)
    if (!answer.ok) return
    expect(answer.value).toMatchObject({ state: 'MERGED', branch: MERGED_BRANCH, base: expect.any(String) })
    expect(answer.value.head).toMatch(/^[0-9a-f]{40}$/)
    expect(typeof answer.value.mergeState).toBe('string')
  })

  it('reads a pull request for a model on keys', async () => {
    const text = await readPullRequest(HERE, MERGED, false, (cwd, args, options) => askGh(gh!, cwd, args, options))
    expect(text).toContain(`#${MERGED}`)
  })

  it('says "no pull requests found" for a branch with none, which is an answer, not a failure', async () => {
    const answer = await branchPullRequests(HERE, gh!, `no-such-branch-${Date.now()}`)
    expect(answer).toEqual({ ok: true, value: [] })
  })

  it('says a repo whose remote isn’t on GitHub is that, not signed out', async () => {
    const dir = scratch()
    git(dir, 'init', '-q', 'elsewhere')
    const repo = join(dir, 'elsewhere')
    git(repo, 'remote', 'add', 'origin', 'https://gitlab.com/example/example.git')
    const answer = await askGh(gh!, repo, ['pr', 'list', '--head', 'main', '--json', 'number'])
    expect(answer).toMatchObject({ ok: false, problem: 'not-github' })
  })
})
