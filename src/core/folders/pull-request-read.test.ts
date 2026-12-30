import { describe, expect, it } from 'vitest'
import type { GhAnswer } from '@shared/settled'
import { MAX_PULL_REQUEST, readPullRequest, type AskGh } from './pull-request-read'

const view = {
  number: 44,
  title: 'Gift wrap: £2.50 with a card',
  url: 'https://github.com/me/shop/pull/44',
  state: 'OPEN',
  isDraft: false,
  author: { login: 'sam' },
  baseRefName: 'main',
  headRefName: 'gift-wrap',
  isCrossRepository: true,
  body: 'Says what gift wrap costs.',
  files: [{ path: 'gifts.md', additions: 2, deletions: 0 }],
  additions: 2,
  deletions: 0,
}

const ghWith = (answers: { view?: GhAnswer<string>; diff?: GhAnswer<string> }) => {
  const asked: string[][] = []
  const buffers: (number | undefined)[] = []
  const gh: AskGh = async (_cwd, args, options) => {
    asked.push(args)
    buffers.push(options?.maxBuffer)
    return args[1] === 'view'
      ? (answers.view ?? { ok: true, value: JSON.stringify(view) })
      : (answers.diff ?? { ok: true, value: 'diff --git a/gifts.md b/gifts.md\n+Gift wrap costs £2.50.\n' })
  }
  return { gh, asked, buffers }
}

describe('reading a pull request for a model on keys (15.11)', () => {
  it('says what it is, who made it, its files and its diff', async () => {
    const { gh, asked } = ghWith({})
    const text = await readPullRequest('/dev/shop', 44, true, gh)
    expect(text).toContain('# #44 Gift wrap: £2.50 with a card (open)')
    expect(text).toContain('By sam · gift-wrap → main · from a fork · 1 file, +2 −0')
    expect(text).toContain('## Description\nSays what gift wrap costs.')
    expect(text).toContain('- gifts.md (+2 −0)')
    expect(text).toContain('```diff\ndiff --git a/gifts.md b/gifts.md\n+Gift wrap costs £2.50.\n```')
    expect(asked.map((a) => a.slice(0, 3))).toEqual([
      ['pr', 'view', '44'],
      ['pr', 'diff', '44'],
    ])
  })

  it('leaves the diff out when asked, and doesn’t ask for it', async () => {
    const { gh, asked } = ghWith({})
    const text = await readPullRequest('/dev/shop', 44, false, gh)
    expect(text).not.toContain('## Changes')
    expect(asked).toHaveLength(1)
  })

  it('keeps a diff with backticks in it one block, and cuts a long one saying so', async () => {
    const ticks = await readPullRequest('/dev/shop', 44, true, ghWith({ diff: { ok: true, value: '+```js\n' } }).gh)
    expect(ticks).toContain('````diff\n+```js\n````')
    // Room for a diff past Node's 1 MiB default, cut afterwards (15.11 review).
    const big = ghWith({})
    await readPullRequest('/dev/shop', 44, true, big.gh)
    expect(big.buffers[1]).toBeGreaterThan(8 * 1024 * 1024)
    const long = 'x'.repeat(MAX_PULL_REQUEST * 2)
    const cut = await readPullRequest('/dev/shop', 44, true, ghWith({ diff: { ok: true, value: long } }).gh)
    expect(cut.length).toBeLessThan(MAX_PULL_REQUEST + 1_000)
    expect(cut).toContain('The diff goes on')
  })

  it('says why when GitHub can’t, or there’s no such pull request', async () => {
    const signedOut = ghWith({ view: { ok: false, problem: 'signed-out', message: 'gh auth login' } }).gh
    await expect(readPullRequest('/dev/shop', 44, true, signedOut)).rejects.toThrow('Couldn’t ask GitHub about #44')
    const none = ghWith({ view: { ok: true, value: '' } }).gh
    await expect(readPullRequest('/dev/shop', 9, true, none)).rejects.toThrow('no pull request #9')
    // The diff failing still reads the rest.
    const noDiff = ghWith({ diff: { ok: false, problem: 'slow', message: 'timed out' } }).gh
    expect(await readPullRequest('/dev/shop', 44, true, noDiff)).toContain('The diff couldn’t be read: timed out')
  })
})
