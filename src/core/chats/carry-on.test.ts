import { describe, expect, it, vi } from 'vitest'
import type { PullRequestCheck } from '@shared/github'
import type { CarryOn } from '@shared/waiting'
import {
  CarryOnWatch,
  CANT_ASK_GIVE_UP_MS,
  CHECKS_GIVE_UP_MS,
  HEAD_WAIT_MS,
  judgeChecks,
  NO_CHECKS_WAIT_MS,
  type CarryOnGitHub,
} from './carry-on'

const check = (name: string, bucket: PullRequestCheck['bucket']): PullRequestCheck => ({
  name,
  workflow: 'CI',
  bucket,
  required: false,
  link: `https://github.com/me/app/actions/${name}`,
})

const onChecks = (askedAt = 0): CarryOn & { on: { kind: 'checks' } } => ({
  id: 'w1',
  chatId: 'c1',
  askedAt,
  then: 'fix whatever failed, then merge.',
  on: { kind: 'checks', folder: '/repo', repo: 'me/app', pr: 7, url: 'https://github.com/me/app/pull/7' },
  said: '',
})

describe('judgeChecks', () => {
  it('waits while a check runs, and says which', () => {
    const checks = [check('Lint', 'pass'), check('Tests', 'pending')]
    expect(judgeChecks(onChecks(), 'OPEN', checks, 1000)).toEqual({ kind: 'wait', said: 'Waiting for Tests.' })
  })

  it('is done when every check has finished, naming the ones that failed', () => {
    expect(judgeChecks(onChecks(), 'OPEN', [check('Lint', 'pass'), check('Docs', 'skipping')], 1000)).toEqual({
      kind: 'done',
      text: '#7’s checks all passed. You asked to carry on when this was done: fix whatever failed, then merge.',
    })
    const failed = judgeChecks(onChecks(), 'OPEN', [check('Lint', 'pass'), check('Tests', 'fail')], 1000)
    expect(failed).toMatchObject({ kind: 'done' })
    expect(failed.kind === 'done' && failed.text).toMatch(
      /^#7’s checks finished, and Tests failed \(https:\/\/github\.com\/me\/app\/actions\/Tests\)\./,
    )
  })

  it('gives checks a couple of minutes to start, and gives up on them after six hours', () => {
    expect(judgeChecks(onChecks(), 'OPEN', [], NO_CHECKS_WAIT_MS - 1)).toMatchObject({ kind: 'wait' })
    expect(judgeChecks(onChecks(), 'OPEN', [], NO_CHECKS_WAIT_MS)).toMatchObject({
      kind: 'done',
      text: expect.stringMatching(/^No checks started on #7\./),
    })
    expect(judgeChecks(onChecks(), 'OPEN', [check('Tests', 'pending')], CHECKS_GIVE_UP_MS)).toMatchObject({
      kind: 'done',
      text: expect.stringMatching(/still running after six hours: Tests\./),
    })
  })

  it('ends when the pull request is merged or closed', () => {
    expect(judgeChecks(onChecks(), 'MERGED', [check('Tests', 'pending')], 0)).toMatchObject({
      text: expect.stringMatching(/^#7 was merged\./),
    })
    expect(judgeChecks(onChecks(), 'CLOSED', [], 0)).toMatchObject({ text: expect.stringMatching(/^#7 was closed\./) })
  })
})

const open = (head = 'abc1234def'): { state: 'OPEN'; head: string } => ({ state: 'OPEN', head })

function watchWith({
  busy = () => false,
  send = vi.fn(async () => {}),
  gh,
  exists = async (id: string) => id !== 'gone',
}: Partial<{
  exists: (id: string) => Promise<boolean>
  busy: (id: string) => boolean
  send: (id: string, text: string) => Promise<void>
  gh: CarryOnGitHub
}> = {}) {
  let saved: CarryOn[] = []
  let now = 1000
  const failed = vi.fn()
  const changed = vi.fn()
  const watch = new CarryOnWatch({
    gh: gh ?? { view: async () => ({ ok: true, value: open() }), checks: async () => ({ ok: true, value: [] }) },
    load: () => saved,
    save: (list) => (saved = list),
    changed,
    busy,
    exists,
    send,
    failed,
    now: () => now,
  })
  return { watch, send, failed, changed, list: () => saved, later: (ms: number) => (now += ms) }
}

describe('CarryOnWatch', () => {
  it('sends pockagent’s message once the time is up, and then forgets the wait', async () => {
    const { watch, send, list, later } = watchWith()
    const wait = watch.ask('c1', { kind: 'time', minutes: 10 }, 'look at the deploy again.')
    expect(wait.on).toEqual({ kind: 'time', at: 1000 + 10 * 60_000 })
    await watch.tick()
    expect(send).not.toHaveBeenCalled()
    later(10 * 60_000)
    await watch.tick()
    expect(send).toHaveBeenCalledWith(
      'c1',
      'The time you asked for is up. You asked to carry on when this was done: look at the deploy again.',
    )
    expect(list()).toEqual([])
  })

  it('keeps one wait a chat, the latest, and keeps the timer within limits', () => {
    const { watch, list } = watchWith()
    watch.ask('c1', { kind: 'time', minutes: 5 }, 'a')
    watch.ask('c1', { kind: 'time', minutes: 100_000 }, 'b')
    watch.ask('c2', { kind: 'time', minutes: 0 }, '')
    expect(list().map((w) => [w.chatId, w.then])).toEqual([
      ['c1', 'b'],
      ['c2', 'carry on with the task.'],
    ])
    expect(list()[0]!.on).toEqual({ kind: 'time', at: 1000 + 240 * 60_000 })
    expect(list()[1]!.on).toEqual({ kind: 'time', at: 1000 + 60_000 })
  })

  it('waits on checks, saying what it heard, and carries on with the result', async () => {
    let checks = [check('Tests', 'pending')]
    const gh: CarryOnGitHub = {
      view: async () => ({ ok: true, value: open() }),
      checks: async () => ({ ok: true, value: checks }),
    }
    const { watch, send, list } = watchWith({ gh })
    watch.ask('c1', onChecks().on, 'merge it.')
    await watch.tick()
    expect(list()[0]!.said).toBe('Waiting for Tests.')
    checks = [check('Tests', 'pass')]
    await watch.tick()
    expect(send).toHaveBeenCalledWith(
      'c1',
      '#7’s checks all passed. You asked to carry on when this was done: merge it.',
    )
  })

  it('keeps waiting when GitHub can’t be asked', async () => {
    const gh: CarryOnGitHub = {
      view: async () => ({ ok: false, problem: 'slow', message: 'timed out' }),
      checks: async () => ({ ok: true, value: [] }),
    }
    const { watch, send, list } = watchWith({ gh })
    watch.ask('c1', onChecks().on, 'merge it.')
    await watch.tick()
    expect(send).not.toHaveBeenCalled()
    expect(list()[0]!.said).toBe('Couldn’t ask GitHub (timed out). It tries again in a minute.')
  })

  it('carries on, saying why, when GitHub hasn’t answered for half an hour', async () => {
    const gh: CarryOnGitHub = {
      view: async () => ({ ok: false, problem: 'failed', message: 'no pull requests found' }),
      checks: async () => ({ ok: true, value: [] }),
    }
    const { watch, send, later } = watchWith({ gh })
    watch.ask('c1', onChecks().on, 'merge it.')
    await watch.tick()
    later(CANT_ASK_GIVE_UP_MS - 1)
    await watch.tick()
    expect(send).not.toHaveBeenCalled()
    later(1)
    await watch.tick()
    expect(send).toHaveBeenCalledWith(
      'c1',
      expect.stringMatching(/^pockagent couldn’t ask GitHub about #7 for half an hour: no pull requests found/),
    )
  })

  it('waits on a newer push since it was asked, not the one pinned', async () => {
    const gh: CarryOnGitHub = {
      view: async () => ({ ok: true, value: open('newer22ccc') }),
      checks: async () => ({ ok: true, value: [check('Tests', 'pending')] }),
    }
    const { watch, list } = watchWith({ gh })
    watch.ask('c1', { ...onChecks().on, head: 'new1111bbb', was: 'old0000aaa' }, 'merge it.')
    await watch.tick()
    expect(list()[0]).toMatchObject({ said: 'Waiting for Tests.', on: { head: 'newer22ccc' } })
  })

  it('doesn’t send the wait of a chat marked done meanwhile', async () => {
    let busy = true
    let done = false
    const { watch, send, list, later } = watchWith({ busy: () => busy, exists: async () => !done })
    watch.ask('c1', { kind: 'time', minutes: 1 }, 'go on.')
    later(60_000)
    await watch.tick()
    done = true
    busy = false
    await watch.free('c1')
    expect(send).not.toHaveBeenCalled()
    expect(list()).toEqual([])
  })

  it('holds the message while a reply runs, and sends it once the chat is free', async () => {
    let busy = true
    const { watch, send, list, later } = watchWith({ busy: () => busy })
    watch.ask('c1', { kind: 'time', minutes: 1 }, 'go on.')
    later(60_000)
    await watch.tick()
    expect(send).not.toHaveBeenCalled()
    expect(list()[0]!.ready).toMatch(/^The time you asked for is up/)
    busy = false
    await watch.free('c1')
    expect(send).toHaveBeenCalledTimes(1)
    expect(list()).toEqual([])
  })

  it('keeps it for later when a message of yours started first, and says when sending fails', async () => {
    let busy = false
    const send = vi.fn(async () => {
      busy = true
      throw new Error('Wait for the current reply, or stop it first.')
    })
    const { watch, list, later, failed } = watchWith({ busy: () => busy, send })
    watch.ask('c1', { kind: 'time', minutes: 1 }, 'go on.')
    later(60_000)
    await watch.tick()
    expect(list()[0]!.ready).toMatch(/^The time you asked for is up/)
    expect(failed).not.toHaveBeenCalled()

    const refused = watchWith({ send: async () => Promise.reject(new Error('Past your spending limit.')) })
    refused.watch.ask('c1', { kind: 'time', minutes: 1 }, 'go on.')
    refused.later(60_000)
    await refused.watch.tick()
    expect(refused.failed).toHaveBeenCalledWith('c1', 'Past your spending limit.')
    expect(refused.list()).toEqual([])
  })

  it('waits for GitHub to show the commit pushed, not the old one’s finished checks', async () => {
    let head = 'old0000aaa'
    let checks = [check('Tests', 'pass')]
    const gh: CarryOnGitHub = {
      view: async () => ({ ok: true, value: open(head) }),
      checks: async () => ({ ok: true, value: checks }),
    }
    const { watch, send, list, later } = watchWith({ gh })
    watch.ask('c1', { ...onChecks().on, head: 'new1111bbb' }, 'merge it.')
    await watch.tick()
    expect(send).not.toHaveBeenCalled()
    expect(list()[0]!.said).toBe('Waiting for GitHub to show new1111, the commit pushed.')
    // Shown a minute later, with no checks yet: they get their couple of minutes from then.
    later(60_000)
    head = 'new1111bbb'
    checks = []
    await watch.tick()
    later(NO_CHECKS_WAIT_MS - 1)
    await watch.tick()
    expect(send).not.toHaveBeenCalled()
    checks = [check('Tests', 'pass')]
    await watch.tick()
    expect(send).toHaveBeenCalledWith(
      'c1',
      '#7’s checks all passed. You asked to carry on when this was done: merge it.',
    )

    // Never shown: it carries on after a while, saying so.
    const never = watchWith({ gh: { ...gh, view: async () => ({ ok: true, value: open('old0000aaa') }) } })
    never.watch.ask('c1', { ...onChecks().on, head: 'new1111bbb' }, 'merge it.')
    never.later(HEAD_WAIT_MS)
    await never.watch.tick()
    expect(never.send).toHaveBeenCalledWith(
      'c1',
      expect.stringMatching(/^GitHub shows #7 at old0000, not new1111 .* Was it pushed\?/),
    )
  })

  it('doesn’t send a wait stopped, or sent, while GitHub was asked', async () => {
    // GitHub answers when `answer` is called: a pass waits on it meanwhile.
    const slowGitHub = (): { gh: CarryOnGitHub; answer: () => void } => {
      let answer = (): void => {}
      const answered = new Promise<void>((done) => (answer = done))
      const gh: CarryOnGitHub = {
        view: async () => {
          await answered
          return { ok: true, value: open() }
        },
        checks: async () => ({ ok: true, value: [check('Tests', 'pass')] }),
      }
      return { gh, answer }
    }
    const stopped = slowGitHub()
    const { watch, send } = watchWith({ gh: stopped.gh })
    watch.ask('c1', onChecks().on, 'merge it.')
    const pass = watch.tick()
    watch.cancel('c1')
    stopped.answer()
    await pass
    expect(send).not.toHaveBeenCalled()

    // Ready in one chat and freed while a pass asks GitHub about another: sent once.
    const freed = slowGitHub()
    let busy = true
    const sent = vi.fn<(id: string, text: string) => Promise<void>>(async () => {})
    const twice = watchWith({ gh: freed.gh, busy: () => busy, send: sent })
    twice.watch.ask('c1', { kind: 'time', minutes: 1 }, 'go on.')
    twice.later(60_000)
    await twice.watch.tick()
    twice.watch.ask('c2', onChecks().on, 'merge it.')
    busy = false
    const slow = twice.watch.tick()
    await twice.watch.free('c1')
    freed.answer()
    await slow
    expect(sent.mock.calls.filter(([id]) => id === 'c1')).toHaveLength(1)
  })

  it('tries again each minute when the chat can’t start a reply, saying so once', async () => {
    let refuse = true
    const send = vi.fn(async () => {
      if (refuse)
        throw Object.assign(new Error('Updating the branch, so nothing starts here till it’s done.'), {
          notStarted: true,
        })
    })
    const { watch, list, later, failed } = watchWith({ send })
    watch.ask('c1', { kind: 'time', minutes: 1 }, 'go on.')
    later(60_000)
    await watch.tick()
    expect(list()[0]).toMatchObject({ ready: expect.stringMatching(/^The time you asked for is up/), stuck: true })
    await watch.tick()
    expect(failed).toHaveBeenCalledTimes(1)
    refuse = false
    await watch.tick()
    expect(send).toHaveBeenCalledTimes(3)
    expect(list()).toEqual([])
  })

  it('drops the wait of a chat that’s gone, and cancels by chat or id', async () => {
    const { watch, list } = watchWith()
    watch.ask('gone', { kind: 'time', minutes: 1 }, 'x')
    await watch.tick()
    expect(list()).toEqual([])
    const wait = watch.ask('c1', { kind: 'time', minutes: 1 }, 'x')
    expect(watch.cancel('c1')?.id).toBe(wait.id)
    expect(watch.cancel(wait.id)).toBeNull()
  })
})
