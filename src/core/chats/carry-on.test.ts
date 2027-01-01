import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_READ } from '@shared/chat-tools'
import type { PullRequestCheck } from '@shared/github'
import { messageText } from '@shared/message-parts'
import type { AttachmentInput, Message } from '@shared/types'
import type { CarryOn } from '@shared/waiting'
import {
  CarryOnWatch,
  CANT_ASK_GIVE_UP_MS,
  CARRY_ON_FREE_MS,
  CHATS_GIVE_UP_MS,
  CHECKS_GIVE_UP_MS,
  HEAD_WAIT_MS,
  STOPPED_GRACE_MS,
  carryOnWords,
  chatsMessage,
  judgeChecks,
  readOutsideBy,
  NO_CHECKS_WAIT_MS,
  type CarryOnGitHub,
  type ChatLook,
  type LastReply,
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

describe('waiting on chats it started', () => {
  type Child = { state: ChatLook['state']; title: string; done?: boolean; replies: Message[] }
  const reply = (id: string, text: string, status: LastReply['status'] = 'complete'): Message =>
    ({
      id,
      role: 'assistant',
      parts: [{ type: 'text', text }],
      status,
      error: status === 'error' ? 'Rate limited' : null,
    }) as Message

  function chatsWatch({ busy = () => false }: { busy?: (id: string) => boolean } = {}) {
    let saved: CarryOn[] = []
    let now = 1000
    const children = new Map<string, Child>()
    const send = vi.fn<(chatId: string, text: string, files?: AttachmentInput[]) => Promise<void>>(async () => {})
    const watch = new CarryOnWatch({
      gh: { view: async () => ({ ok: true, value: open() }), checks: async () => ({ ok: true, value: [] }) },
      load: () => saved,
      save: (list) => (saved = list),
      changed: () => {},
      busy,
      exists: async (id) => id !== 'gone',
      send,
      failed: vi.fn(),
      look: async (id) => {
        const child = children.get(id)!
        if (child.state === 'deleted') return { state: 'deleted' }
        const last = child.replies.at(-1)
        if (child.state === 'idle')
          return {
            state: 'idle',
            title: child.title,
            done: !!child.done,
            reply: last ? { id: last.id, status: last.status } : null,
          }
        return { state: child.state, title: child.title, done: !!child.done }
      },
      lastReply: async (id, messageId) => {
        const replies = children.get(id)!.replies
        const found = replies.find((m) => m.id === messageId) ?? replies.at(-1)
        return found
          ? { text: messageText(found), status: found.status, error: found.error, outside: found.id.startsWith('web') }
          : null
      },
      now: () => now,
    })
    const child = (id: string, title: string, state: ChatLook['state'] = 'busy'): Child => {
      const made: Child = { state, title, replies: [] }
      children.set(id, made)
      return made
    }
    // Time goes by, on both clocks: the watch's, and the timers' that look again after a moment idle.
    const later = async (ms: number): Promise<void> => {
      now += ms
      await vi.advanceTimersByTimeAsync(ms)
    }
    return { watch, send, child, later, list: () => saved }
  }

  // A moment idle, and the look the watch has due then: it looks a little after.
  const MOMENT = CARRY_ON_FREE_MS + 100

  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('wakes the chat once, when the last one it started ends, with their last messages', async () => {
    const { watch, send, child, later, list } = chatsWatch()
    const review = child('k1', 'Review #512')
    const docs = child('k2', 'Docs')
    watch.ask('p1', { kind: 'chat', chatId: 'k1', title: 'Review #512', model: 'Codex' }, 'fix what it finds.')
    watch.ask('p1', { kind: 'chat', chatId: 'k2', title: 'Docs' }, '')
    expect(list()).toHaveLength(1)
    expect(list()[0]!.then).toBe('fix what it finds.')
    review.state = 'idle'
    review.replies.push(reply('r1', 'Two bugs: …'))
    await watch.lookAtChats()
    await later(MOMENT)
    expect(send).not.toHaveBeenCalled()
    expect(list()[0]!.on).toMatchObject({ chats: [{ id: 'k1', state: 'ended', reply: 'r1' }, { state: 'running' }] })
    docs.state = 'idle'
    docs.replies.push(reply('r2', 'Updated the README.'))
    await watch.lookAtChats()
    await later(MOMENT)
    expect(send).toHaveBeenCalledOnce()
    const [chatId, text, files] = send.mock.calls[0]!
    expect(chatId).toBe('p1')
    expect(text).toContain('The chats you started:')
    expect(text).toContain('[“Review #512”](pockagent://chat/k1) has finished.')
    expect(text).toContain('Their last messages are attached.')
    expect(text).toMatch(/You asked to carry on when this was done: fix what it finds\.$/)
    expect(files!.map((f) => [f.name, f.chat, new TextDecoder().decode(f.data)])).toEqual([
      ['Review #512', { chatId: 'k1', title: 'Review #512', form: 'reply' }, 'Two bugs: …'],
      ['Docs', { chatId: 'k2', title: 'Docs', form: 'reply' }, 'Updated the README.'],
    ])
    expect(list()).toEqual([])
  })

  it('counts a chat as ended only after a moment idle, and a minute after a reply you stopped', async () => {
    const { watch, send, child, later } = chatsWatch()
    const review = child('k1', 'Review')
    watch.ask('p1', { kind: 'chat', chatId: 'k1', title: 'Review' }, '')
    // Idle for an instant between its reply and its next (its own carry-on going): not ended.
    review.state = 'idle'
    review.replies.push(reply('r1', 'Halfway.'))
    await watch.lookAtChats()
    review.state = 'busy'
    await later(MOMENT)
    expect(send).not.toHaveBeenCalled()
    // Stopped by you: a minute to type a correction before it counts.
    review.state = 'idle'
    review.replies.push(reply('r2', 'Half a', 'stopped'))
    await watch.lookAtChats()
    await later(MOMENT)
    expect(send).not.toHaveBeenCalled()
    await later(STOPPED_GRACE_MS)
    expect(send).toHaveBeenCalledOnce()
    expect(send.mock.calls[0]![1]).toMatch(
      /^\[“Review”\]\(pockagent:\/\/chat\/k1\) was stopped before it finished\. Its last message is attached\./,
    )
  })

  it('passes on the reply a chat ended with, not what was said there since', async () => {
    const { watch, send, child, later } = chatsWatch({ busy: (id) => id === 'p1' && parentBusy })
    let parentBusy = true
    const review = child('k1', 'Review')
    watch.ask('p1', { kind: 'chat', chatId: 'k1', title: 'Review' }, '')
    review.state = 'idle'
    review.replies.push(reply('r1', 'The answer.'))
    await watch.lookAtChats()
    await later(MOMENT)
    // This chat's reply still runs: kept for when it's free, as any carry-on.
    expect(send).not.toHaveBeenCalled()
    review.replies.push(reply('r2', 'Something you asked it afterwards.'))
    parentBusy = false
    await watch.free('p1')
    expect(new TextDecoder().decode(send.mock.calls[0]![2]![0]!.data)).toBe('The answer.')
  })

  it('waits for one started later in the same reply, after the first ended', async () => {
    let parentBusy = true
    const { watch, send, child, later, list } = chatsWatch({ busy: (id) => id === 'p1' && parentBusy })
    const first = child('k1', 'First')
    watch.ask('p1', { kind: 'chat', chatId: 'k1', title: 'First' }, '')
    first.state = 'idle'
    first.replies.push(reply('r1', 'Done fast.'))
    await watch.lookAtChats()
    await later(MOMENT)
    expect(list()[0]!.ready).toBeTruthy()
    const second = child('k2', 'Second')
    watch.ask('p1', { kind: 'chat', chatId: 'k2', title: 'Second' }, '')
    expect(list()[0]!.ready).toBeUndefined()
    parentBusy = false
    await watch.free('p1')
    await watch.lookAtChats()
    expect(send).not.toHaveBeenCalled()
    second.state = 'idle'
    second.replies.push(reply('r2', 'Done slow.'))
    await watch.lookAtChats()
    await later(MOMENT)
    expect(send).toHaveBeenCalledOnce()
    expect(send.mock.calls[0]![2]).toHaveLength(2)
  })

  it('wakes the chat when one it started is deleted or marked done, saying so', async () => {
    const { watch, send, child, later } = chatsWatch()
    child('k1', 'Review', 'deleted')
    watch.ask('p1', { kind: 'chat', chatId: 'k1', title: 'Review' }, '')
    await watch.lookAtChats()
    expect(send.mock.calls[0]![1]).toMatch(/^\[“Review”\]\(pockagent:\/\/chat\/k1\) was deleted before it finished/)
    expect(send.mock.calls[0]![2]).toEqual([])
    const docs = child('k2', 'Docs', 'busy')
    watch.ask('p2', { kind: 'chat', chatId: 'k2', title: 'Docs' }, '')
    // Marked done mid-reply: busy wins, so it ends when that reply does.
    docs.done = true
    await watch.lookAtChats()
    expect(send).toHaveBeenCalledOnce()
    docs.state = 'idle'
    docs.replies.push(reply('r1', 'All done.'))
    await watch.lookAtChats()
    await later(MOMENT)
    expect(send.mock.calls[1]![1]).toMatch(/has finished\. It was marked done\. Its last message is attached\./)
  })

  it('says a started chat needs you, and never gives up while one replies or needs you', async () => {
    const { watch, send, child, later, list } = chatsWatch()
    const review = child('k1', 'Review', 'needs-you')
    watch.ask('p1', { kind: 'chat', chatId: 'k1', title: 'Review' }, '')
    await watch.lookAtChats()
    expect(list()[0]!.on).toMatchObject({ chats: [{ state: 'needs-you' }] })
    expect(list()[0]!.said).toBe('“Review” needs you.')
    await later(CHATS_GIVE_UP_MS)
    await watch.tick()
    review.state = 'busy'
    await watch.tick()
    expect(send).not.toHaveBeenCalled()
    // Waiting to carry on by itself (its own carry-on, which may be stuck): past six hours it goes.
    review.state = 'waits'
    await watch.tick()
    expect(send.mock.calls[0]![1]).toMatch(
      /is waiting to carry on by itself, and pockagent stopped waiting for it after six hours/,
    )
  })

  it('forgets a started chat you undid, and doesn’t wake the chat for it', async () => {
    const { watch, send, child, later, list } = chatsWatch()
    const first = child('k1', 'First')
    child('k2', 'Undone')
    watch.ask('p1', { kind: 'chat', chatId: 'k1', title: 'First' }, '')
    watch.ask('p1', { kind: 'chat', chatId: 'k2', title: 'Undone' }, '')
    first.state = 'idle'
    first.replies.push(reply('r1', 'Answer.'))
    await watch.lookAtChats()
    await later(MOMENT)
    watch.forget('k2')
    await later(0)
    expect(send).toHaveBeenCalledOnce()
    expect(send.mock.calls[0]![2]).toHaveLength(1)
    child('k3', 'Alone')
    watch.ask('p2', { kind: 'chat', chatId: 'k3', title: 'Alone' }, '')
    watch.forget('k3')
    expect(list()).toEqual([])
  })

  it('replaces a timer or checks with a wait on chats, and the other way round', () => {
    const { watch, child, list } = chatsWatch()
    child('k1', 'Review')
    watch.ask('p1', { kind: 'time', minutes: 5 }, 'a')
    watch.ask('p1', { kind: 'chat', chatId: 'k1', title: 'Review' }, 'b')
    expect(list()).toMatchObject([{ then: 'b', on: { kind: 'chats' } }])
    expect(carryOnWords(list()[0]!)).toBe('“Review”')
    watch.ask('p1', { kind: 'time', minutes: 5 }, 'c')
    expect(list()).toMatchObject([{ then: 'c', on: { kind: 'time' } }])
  })

  it('puts back the timer it replaced when Undo takes away every chat', () => {
    const { watch, child, list } = chatsWatch()
    child('k1', 'Review')
    const timer = watch.ask('p1', { kind: 'time', minutes: 30 }, 'check the deploy.')
    watch.ask('p1', { kind: 'chat', chatId: 'k1', title: 'Review' }, '')
    watch.forget('k1')
    expect(list()).toEqual([
      {
        id: list()[0]!.id,
        chatId: 'p1',
        askedAt: timer.askedAt,
        then: 'check the deploy.',
        on: timer.on,
        said: timer.said,
      },
    ])
  })

  it('leaves one that settled while its chat replied to `free`, so a message you queued goes first', async () => {
    let parentBusy = true
    const { watch, send, child, later } = chatsWatch({ busy: (id) => id === 'p1' && parentBusy })
    const review = child('k1', 'Review')
    watch.ask('p1', { kind: 'chat', chatId: 'k1', title: 'Review' }, '')
    review.state = 'idle'
    review.replies.push(reply('r1', 'Done.'))
    await watch.lookAtChats()
    await later(MOMENT)
    parentBusy = false
    // The status change as its reply ends looks again: it doesn't send there.
    await watch.lookAtChats()
    expect(send).not.toHaveBeenCalled()
    await watch.free('p1')
    expect(send).toHaveBeenCalledOnce()
  })

  it('gives each chat its six hours from when it joined', async () => {
    const { watch, send, child, later } = chatsWatch()
    child('k1', 'First', 'waits')
    watch.ask('p1', { kind: 'chat', chatId: 'k1', title: 'First' }, '')
    await later(CHATS_GIVE_UP_MS - 60_000)
    child('k2', 'Second', 'waits')
    watch.ask('p1', { kind: 'chat', chatId: 'k2', title: 'Second' }, '')
    await later(60_000)
    await watch.lookAtChats()
    expect(send).not.toHaveBeenCalled()
    await later(CHATS_GIVE_UP_MS)
    await watch.lookAtChats()
    expect(send).toHaveBeenCalledOnce()
  })

  it('drops the wait of a chat deleted while it waits', async () => {
    const { watch, send, child, list } = chatsWatch()
    child('k1', 'Review', 'idle')
    watch.ask('gone', { kind: 'chat', chatId: 'k1', title: 'Review' }, '')
    await watch.lookAtChats()
    expect(list()).toEqual([])
    expect(send).not.toHaveBeenCalled()
  })
})

describe('chatsMessage', () => {
  const wait = (chats: CarryOn['on'] & { kind: 'chats' }): CarryOn & { on: { kind: 'chats' } } => ({
    id: 'w',
    chatId: 'p1',
    askedAt: 0,
    then: 'carry on.',
    on: chats,
    said: '',
  })

  it('shares read_chat’s cut between several, and marks one that read outside text', () => {
    const long = 'x'.repeat(MAX_READ)
    const { files } = chatsMessage(
      wait({
        kind: 'chats',
        chats: [
          { id: 'a', title: 'A', state: 'ended' },
          { id: 'b', title: 'B', state: 'ended' },
        ],
      }),
      [
        { text: long, status: 'complete', error: null, outside: true },
        { text: 'short', status: 'complete', error: null, outside: false },
      ],
    )
    const first = new TextDecoder().decode(files[0]!.data)
    expect(first.startsWith('x'.repeat(MAX_READ / 2))).toBe(true)
    expect(first).toMatch(/\[The message goes on; this is its first 30,000 characters\.\]$/)
    expect(files[0]!.chat).toEqual({ chatId: 'a', title: 'A', form: 'reply', outside: true })
    expect(files[1]!.chat).toEqual({ chatId: 'b', title: 'B', form: 'reply' })
  })

  it('says a failure, and a chat that ended without a reply', () => {
    const { text, files } = chatsMessage(
      wait({
        kind: 'chats',
        chats: [
          { id: 'a', title: 'A', state: 'ended' },
          { id: 'b', title: 'B', state: 'ended' },
        ],
      }),
      [{ text: '', status: 'error', error: 'Rate limited', outside: false }, null],
    )
    expect(files).toEqual([])
    expect(text).toContain('- [“A”](pockagent://chat/a) failed: Rate limited.')
    expect(text).toContain('- [“B”](pockagent://chat/b) ended without a reply.')
  })
})

describe('readOutsideBy', () => {
  const tool = (toolName: string, input: unknown = {}, more: object = {}): Message =>
    ({
      role: 'assistant',
      parts: [{ type: 'tool', toolName, input, state: 'done', ...more }],
      attachments: [],
    }) as unknown as Message
  const none = () => undefined

  it('counts what the runner counts, in any reply up to the one passed on', () => {
    expect(readOutsideBy([tool('mark_chat_done'), tool('merge_when_green')], none)).toBe(false)
    // Ours built for a chat only, which the app's list doesn't have: read_pull_request, knowledge.
    expect(readOutsideBy([tool('read_pull_request', { pr: 7 })], none)).toBe(true)
    expect(readOutsideBy([tool('search_knowledge')], none)).toBe(true)
    expect(readOutsideBy([tool('find_chats', { query: '' })], none)).toBe(false)
    expect(readOutsideBy([tool('find_chats', { query: 'tram' })], none)).toBe(true)
    expect(readOutsideBy([tool('use_worktree', { pr: 7 })], none)).toBe(true)
    expect(readOutsideBy([tool('WebFetch', {}, { harness: true })], none)).toBe(true)
    expect(readOutsideBy([tool('Read', {}, { harness: true })], none)).toBe(false)
    expect(readOutsideBy([tool('web_search', {}, { provider: true })], none)).toBe(true)
    const known = (name: string) => (name === 'calculator' ? ({ readsOutside: false } as never) : undefined)
    expect(readOutsideBy([tool('calculator')], known)).toBe(false)
    const page = { role: 'user', parts: [], attachments: [{ kind: 'page' }] } as unknown as Message
    expect(readOutsideBy([page, tool('mark_chat_done')], none)).toBe(true)
    expect(readOutsideBy([tool('mark_chat_done')], none, true)).toBe(true)
  })
})
