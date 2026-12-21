import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UpdateStatus } from '@shared/updates'
import { LAUNCH_DELAY_MS, updateError, Updates, type UpdateFeed } from './updates'

const DAY = 24 * 60 * 60 * 1000

/** A feed that answers with `next` (a version, or null for none) and downloads when `finish` is called. */
function fakeFeed(next: string | null = '0.9.1') {
  let finish: () => void = () => {}
  let fail: (error: Error) => void = () => {}
  let progress: (percent: number) => void = () => {}
  const answer = { next }
  const feed = {
    check: vi.fn<UpdateFeed['check']>(async () =>
      answer.next === null
        ? null
        : {
            version: answer.next,
            downloaded: new Promise<void>((resolve, reject) => {
              finish = resolve
              fail = reject
            }),
          },
    ),
    onProgress: (listener: (percent: number) => void) => (progress = listener),
    install: vi.fn(),
  } satisfies UpdateFeed
  return { feed, finish: () => finish(), fail: (e: Error) => fail(e), progress: (p: number) => progress(p) }
}

function setup(
  options: {
    next?: string | null
    prefs?: Partial<{ auto: boolean; betas: boolean; localOnly: boolean }>
    installed?: boolean
    checkedAt?: number | null
  } = {},
) {
  const fake = fakeFeed(options.next === undefined ? '0.9.1' : options.next)
  const prefs = { auto: true, betas: false, localOnly: false, ...options.prefs }
  let checkedAt = options.checkedAt ?? null
  let running: string | null = null
  const changes: UpdateStatus[] = []
  const updates = new Updates({
    feed: fake.feed,
    installed: options.installed ?? true,
    prefs: () => prefs,
    running: () => running,
    checkedAt: { get: () => checkedAt, set: (at) => (checkedAt = at) },
    onChange: (status) => changes.push(status),
    now: () => Date.now(),
  })
  return {
    ...fake,
    updates,
    prefs,
    changes,
    checkedAt: () => checkedAt,
    setRunning: (what: string | null) => (running = what),
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-21T09:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('Updates', () => {
  it('finds a newer version, downloads it, and waits for you', async () => {
    const { updates, feed, finish, progress, changes } = setup()
    const checked = updates.check()
    await vi.waitFor(() => expect(updates.current()).toMatchObject({ kind: 'downloading', version: '0.9.1' }))
    progress(42.7)
    expect(updates.current()).toEqual({ kind: 'downloading', version: '0.9.1', percent: 42 })
    finish()
    expect(await checked).toEqual({ kind: 'ready', version: '0.9.1', waitingFor: null })
    expect(changes.map((c) => c.kind)).toEqual(['checking', 'downloading', 'downloading', 'ready'])
    expect(feed.install).not.toHaveBeenCalled()
  })

  it('says when it last checked and found nothing', async () => {
    const { updates, checkedAt } = setup({ next: null })
    expect(await updates.check()).toEqual({ kind: 'idle', checkedAt: Date.now() })
    expect(checkedAt()).toBe(Date.now())
  })

  it('asks for betas only when Get betas is on', async () => {
    const { updates, feed, prefs } = setup({ next: null })
    await updates.check()
    prefs.betas = true
    await updates.check()
    expect(feed.check.mock.calls.map(([betas]) => betas)).toEqual([false, true])
  })

  it('stays off in a development build and in Local Only, but keeps a downloaded version', async () => {
    expect(setup({ installed: false }).updates.current()).toEqual({ kind: 'off', reason: 'development' })
    const { updates, feed, prefs, finish } = setup()
    prefs.localOnly = true
    expect(await updates.check()).toEqual({ kind: 'off', reason: 'local-only' })
    expect(feed.check).not.toHaveBeenCalled()
    prefs.localOnly = false
    const checked = updates.check()
    await vi.waitFor(() => expect(updates.current().kind).toBe('downloading'))
    finish()
    await checked
    prefs.localOnly = true
    expect(updates.current()).toMatchObject({ kind: 'ready' })
  })

  it('checks once at launch and then once a day, only while automatic checks are on', async () => {
    const { updates, feed, prefs } = setup({ next: null })
    updates.start()
    await vi.advanceTimersByTimeAsync(LAUNCH_DELAY_MS)
    expect(feed.check).toHaveBeenCalledTimes(1)
    // Ticks are hourly, so the next one is the first tick a day after that check.
    await vi.advanceTimersByTimeAsync(DAY - LAUNCH_DELAY_MS)
    expect(feed.check).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000)
    expect(feed.check).toHaveBeenCalledTimes(2)
    prefs.auto = false
    await vi.advanceTimersByTimeAsync(2 * DAY)
    expect(feed.check).toHaveBeenCalledTimes(2)
    updates.stop()
  })

  it('makes no automatic check with automatic checks off, but Check for updates still works', async () => {
    const { updates, feed } = setup({ next: null, prefs: { auto: false } })
    updates.start()
    await vi.advanceTimersByTimeAsync(2 * DAY)
    expect(feed.check).not.toHaveBeenCalled()
    await updates.check()
    expect(feed.check).toHaveBeenCalledTimes(1)
    updates.stop()
  })

  it('tries again within the hour after a failed check', async () => {
    const { updates, feed } = setup({ checkedAt: Date.now() - 2 * DAY })
    feed.check.mockRejectedValueOnce(new Error('net::ERR_INTERNET_DISCONNECTED'))
    updates.start()
    await vi.advanceTimersByTimeAsync(LAUNCH_DELAY_MS)
    expect(updates.current()).toMatchObject({ kind: 'failed', message: 'You’re offline.' })
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000)
    expect(feed.check).toHaveBeenCalledTimes(2)
    updates.stop()
  })

  it('reports a failed download, and tries again within the hour', async () => {
    const { updates, feed, fail, checkedAt } = setup({ checkedAt: Date.now() - 2 * DAY })
    const before = checkedAt()
    const checked = updates.check()
    await vi.waitFor(() => expect(updates.current().kind).toBe('downloading'))
    fail(new Error('Cannot update while running on a read-only volume'))
    expect(await checked).toMatchObject({
      kind: 'failed',
      message: 'Move pockagent to your Applications folder to update it.',
    })
    // Finding a version isn't a check that worked until it's downloaded.
    expect(checkedAt()).toBe(before)
    // The check at launch fails its download too; the next hour's tries again.
    updates.start()
    await vi.advanceTimersByTimeAsync(LAUNCH_DELAY_MS)
    expect(feed.check).toHaveBeenCalledTimes(2)
    fail(new Error('net::ERR_NETWORK_CHANGED'))
    await vi.waitFor(() => expect(updates.current()).toMatchObject({ kind: 'failed', message: 'You’re offline.' }))
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000)
    expect(feed.check).toHaveBeenCalledTimes(3)
    updates.stop()
  })

  it('looks for a beta at once when you turn Get betas on', async () => {
    const { updates, feed, prefs } = setup({ next: null, checkedAt: Date.now() })
    prefs.betas = true
    updates.settingsChanged({ auto: true, betas: false, localOnly: false })
    await vi.waitFor(() => expect(feed.check).toHaveBeenCalledWith(true))
  })

  it('checks one thing at a time', async () => {
    const { updates, feed } = setup({ next: null })
    await Promise.all([updates.check(), updates.check()])
    expect(feed.check).toHaveBeenCalledTimes(1)
  })

  describe('restarting', () => {
    async function ready() {
      const s = setup()
      const checked = s.updates.check()
      await vi.waitFor(() => expect(s.updates.current().kind).toBe('downloading'))
      s.finish()
      await checked
      return s
    }

    it('installs at once when nothing is running, and only then', async () => {
      const { updates, feed, setRunning } = await ready()
      updates.restart()
      expect(feed.install).toHaveBeenCalledTimes(1)
      // Should installing not quit, a reply that starts and ends later doesn't set it off again.
      setRunning('the reply')
      updates.runningChanged()
      setRunning(null)
      updates.runningChanged()
      expect(feed.install).toHaveBeenCalledTimes(1)
      expect(updates.current()).toMatchObject({ kind: 'ready', waitingFor: null })
    })

    it('waits for a reply to finish, saying so, then installs', async () => {
      const { updates, feed, setRunning } = await ready()
      setRunning('the reply')
      expect(updates.restart()).toEqual({ kind: 'ready', version: '0.9.1', waitingFor: 'the reply' })
      setRunning('the recording')
      updates.runningChanged()
      expect(updates.current()).toMatchObject({ waitingFor: 'the recording' })
      expect(feed.install).not.toHaveBeenCalled()
      setRunning(null)
      updates.runningChanged()
      expect(feed.install).toHaveBeenCalledTimes(1)
    })

    it('can be called off while it waits', async () => {
      const { updates, feed, setRunning } = await ready()
      setRunning('2 replies')
      updates.restart()
      updates.cancelRestart()
      expect(updates.current()).toMatchObject({ kind: 'ready', waitingFor: null })
      setRunning(null)
      updates.runningChanged()
      expect(feed.install).not.toHaveBeenCalled()
    })

    it('does nothing before a version is downloaded', () => {
      const { updates, feed } = setup()
      expect(updates.restart()).toEqual({ kind: 'idle', checkedAt: null })
      expect(feed.install).not.toHaveBeenCalled()
    })
  })
})

describe('updateError', () => {
  it('says what went wrong in a sentence', () => {
    const coded = (code: string) => Object.assign(new Error('x'), { code })
    expect(updateError(coded('ERR_UPDATER_NO_PUBLISHED_VERSIONS'))).toBe('There are no releases on GitHub yet.')
    const latest = (message: string) =>
      Object.assign(new Error(message), { code: 'ERR_UPDATER_LATEST_VERSION_NOT_FOUND' })
    expect(updateError(latest('Unable to find latest version on GitHub: HttpError: 404 "Not Found"'))).toBe(
      'There are no releases on GitHub yet.',
    )
    expect(updateError(latest('Unable to find latest version on GitHub: HttpError: 503'))).toBe('GitHub didn’t answer.')
    expect(updateError(coded('ERR_UPDATER_CHANNEL_FILE_NOT_FOUND'))).toBe(
      'The newest release on GitHub is missing its update files.',
    )
    expect(updateError(new Error('HttpError: 503\nmore'))).toBe('GitHub didn’t answer: HttpError: 503')
  })
})
