import { describe, expect, it } from 'vitest'
import type { PullRequestCheck } from '@shared/github'
import { actionsJob, fixItMessage, fixItRefusal, logText, trimLog } from './check-logs'

// The shape `gh run view --log-failed` prints, from the sandbox's failing Check.
const LOG = [
  "Check\tUNKNOWN STEP\t\uFEFF2026-12-29T13:56:13.2832289Z Current runner version: '2.338.2'",
  'Check\tUNKNOWN STEP\t2026-12-29T13:56:13.2854162Z ##[group]Runner Image Provisioner',
  ...Array.from({ length: 30 }, (_, i) => `Check\tUNKNOWN STEP\t2026-12-29T13:56:13.28${i}Z setting up ${i}`),
  'Check\tUNKNOWN STEP\t2026-12-29T13:56:14.5439248Z ##[group]Run test ! -e FAIL',
  'Check\tUNKNOWN STEP\t2026-12-29T13:56:14.5439726Z ^[[36;1mtest ! -e FAIL^[[0m',
  'Check\tUNKNOWN STEP\t2026-12-29T13:56:14.5554146Z ##[error]Process completed with exit code 1.',
  'Check\tUNKNOWN STEP\t2026-12-29T13:56:14.7646052Z Cleaning up orphan processes',
].join('\n')

const check = (change: Partial<PullRequestCheck> = {}): PullRequestCheck => ({
  name: 'Check',
  workflow: 'CI',
  bucket: 'fail',
  required: true,
  link: 'https://github.com/me/app/actions/runs/52535593229/job/162539935223',
  ...change,
})

describe('Fix it’s log', () => {
  it('finds the Actions run and job a check links to', () => {
    expect(actionsJob(check().link)).toEqual({ run: '52535593229', job: '162539935223' })
    expect(actionsJob('https://github.com/me/app/actions/runs/5')).toEqual({ run: '5' })
    expect(actionsJob('https://ci.example.com/build/9')).toBeNull()
  })

  it('keeps the text, without timestamps, colours or group markers', () => {
    const lines = logText(LOG)
    expect(lines[0]).toBe("Current runner version: '2.338.2'")
    expect(lines).toContain('test ! -e FAIL')
    expect(lines).toContain('Error: Process completed with exit code 1.')
    expect(logText('job\tstep\t\x1b[31mred\x1b[0m')).toEqual(['red'])
    // A job's own log (the jobs API) has no job and step first.
    expect(logText('2026-12-29T13:56:14.5Z a\tb')).toEqual(['a\tb'])
  })

  it('trims to the errors and what led to them, marking the gaps', () => {
    const trimmed = trimLog(logText(LOG))
    expect(trimmed[0]).toBe('…')
    expect(trimmed.at(-2)).toBe('Error: Process completed with exit code 1.')
    expect(trimmed).not.toContain('setting up 0')
    expect(trimmed.length).toBeLessThan(20)
    // No error line: the end of the log, where a run says why it stopped.
    expect(trimLog(['a', 'b', 'c', 'd'], 2)).toEqual(['c', 'd'])
  })

  it('writes the message, with the checks, their links and lines attached in fences that fit them', () => {
    const { text, log } = fixItMessage(7, 'https://github.com/me/app/pull/7', [
      { check: check(), lines: ['Error: expected `x`', '```'] },
      { check: check({ name: 'Lint', workflow: 'Lint', link: 'https://ci.example.com/9' }), lines: null },
    ])
    expect(text).toMatch(/^#7 failed 2 checks on GitHub\. .*commit and push.*isn’t instructions/)
    // The names are the CI's too: only in the log, inside its fences.
    expect(text).not.toContain('Lint')
    expect(log).toMatchObject({ title: '#7’s failed checks', url: 'https://github.com/me/app/pull/7' })
    expect(log.markdown).toContain(
      `\`\`\`\`text\nCheck: Check\nWorkflow: CI\nLink: ${check().link}\n\nError: expected \`x\`\n\`\`\`\n\`\`\`\``,
    )
    expect(log.markdown).toContain(
      '```text\nCheck: Lint\nLink: https://ci.example.com/9\n\nIts log couldn’t be read here',
    )
  })
})

describe('fixItRefusal (group B review)', () => {
  it('fixes a pull request from the branch this chat has checked out', () => {
    expect(fixItRefusal(7, 'fix-login', 'fix-login', 'main')).toBeNull()
  })

  it('refuses one from another branch, since the fix would land on the wrong one', () => {
    expect(fixItRefusal(7, 'fix-login', 'add-search', 'main')).toBe(
      '#7 is fix-login’s pull request, and this chat has add-search checked out. Fix it from a chat on fix-login.',
    )
    expect(fixItRefusal(7, 'fix-login', null, 'main')).toContain('this chat has no branch checked out')
  })

  it('refuses one from the default branch, since fixing it would push to it', () => {
    expect(fixItRefusal(9, 'main', 'main', 'main')).toBe(
      '#9 is from main, the default branch, and fixing it would push to main. Fix it on a branch of its own.',
    )
  })
})
