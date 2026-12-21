import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CrashNotices,
  dumpTimes,
  KEEP_DUMPS_MS,
  removeOldDumps,
  WindowReloads,
  windowCrashed,
  type CrashState,
} from './crashes'

let dir: string | undefined
afterEach(() => dir && rmSync(dir, { recursive: true, force: true }))

/** AppState's part of it, in memory. */
function memory(
  running: boolean,
  seenAt: number | null,
): CrashState & { saved: { running: boolean; seenAt: number | null } } {
  const holder = {
    saved: { running, seenAt },
    crashState: () => holder.saved,
    setCrashState: (state: { running: boolean; seenAt: number | null }) => {
      holder.saved = state
    },
  }
  return holder
}

describe('dumpTimes', () => {
  it('finds minidumps in any folder under Crashpad, newest first', () => {
    dir = mkdtempSync(join(tmpdir(), 'crashpad-'))
    mkdirSync(join(dir, 'completed'))
    mkdirSync(join(dir, 'pending'))
    const write = (path: string, seconds: number): void => {
      writeFileSync(join(dir!, path), '')
      utimesSync(join(dir!, path), seconds, seconds)
    }
    write('completed/a.dmp', 1000)
    write('pending/b.dmp', 3000)
    write('completed/settings.dat', 5000)
    expect(dumpTimes(dir)).toEqual([3_000_000, 1_000_000])
  })

  it('finds none before Crashpad has made its folder', () => {
    expect(dumpTimes(join(tmpdir(), 'no-such-crashpad'))).toEqual([])
  })
})

describe('removeOldDumps', () => {
  it('deletes minidumps older than a week, and only minidumps', () => {
    dir = mkdtempSync(join(tmpdir(), 'crashpad-'))
    mkdirSync(join(dir, 'completed'))
    const now = 100 * 24 * 60 * 60 * 1000
    const write = (path: string, ms: number): string => {
      writeFileSync(join(dir!, path), '')
      utimesSync(join(dir!, path), ms / 1000, ms / 1000)
      return join(dir!, path)
    }
    const old = write('completed/old.dmp', now - KEEP_DUMPS_MS - 1000)
    const recent = write('completed/recent.dmp', now - KEEP_DUMPS_MS + 60_000)
    const settings = write('settings.dat', now - 2 * KEEP_DUMPS_MS)
    expect(removeOldDumps(dir, now)).toBe(1)
    expect([existsSync(old), existsSync(recent), existsSync(settings)]).toEqual([false, true, true])
  })

  it('does nothing before Crashpad has made its folder', () => {
    expect(removeOldDumps(join(tmpdir(), 'no-such-crashpad'))).toBe(0)
  })
})

describe('CrashNotices', () => {
  it('says the app crashed when it was still running last time and left a new dump', () => {
    const state = memory(true, 100)
    const crashes = new CrashNotices(
      state,
      () => [500, 50],
      () => 1000,
    )
    crashes.launched()
    expect(crashes.current()).toEqual({ kind: 'app', at: 500 })
    expect(state.saved).toEqual({ running: true, seenAt: 1000 })
  })

  it('says nothing after a clean quit, though a helper process left a dump', () => {
    const crashes = new CrashNotices(
      memory(false, 100),
      () => [500],
      () => 1000,
    )
    crashes.launched()
    expect(crashes.current()).toBeNull()
  })

  it('says nothing when it stopped without a dump (killed, or the Mac lost power)', () => {
    const crashes = new CrashNotices(
      memory(true, 100),
      () => [50],
      () => 1000,
    )
    crashes.launched()
    expect(crashes.current()).toBeNull()
  })

  it('doesn’t count dumps from before its first launch', () => {
    const state = memory(true, null)
    const crashes = new CrashNotices(
      state,
      () => [500],
      () => 1000,
    )
    crashes.launched()
    expect(crashes.current()).toBeNull()
    expect(state.saved.seenAt).toBe(1000)
  })

  it('clears the running flag on a clean quit, keeping when dumps were seen', () => {
    const state = memory(true, 1000)
    new CrashNotices(state, () => []).quitting()
    expect(state.saved).toEqual({ running: false, seenAt: 1000 })
  })

  it('holds a window crash until you report it, then counts its dump as seen', () => {
    let now = 1000
    const state = memory(true, 1000)
    const crashes = new CrashNotices(
      state,
      () => [],
      () => now,
    )
    crashes.windowCrashed('oom')
    expect(crashes.current()).toEqual({ kind: 'window', at: 1000, reason: 'oom' })
    now = 2000
    crashes.dismiss()
    expect(crashes.current()).toBeNull()
    expect(state.saved).toEqual({ running: true, seenAt: 2000 })
  })
})

describe('windowCrashed', () => {
  it('tells about a crash or running out of memory, not a kill or a clean exit', () => {
    expect(windowCrashed('crashed')).toBe(true)
    expect(windowCrashed('oom')).toBe(true)
    expect(windowCrashed('killed')).toBe(false)
    expect(windowCrashed('clean-exit')).toBe(false)
    expect(windowCrashed('memory-eviction')).toBe(false)
  })
})

describe('WindowReloads', () => {
  it('reloads three times a minute, then stops, and lets it again a minute on', () => {
    let now = 0
    const reloads = new WindowReloads(() => now)
    expect([reloads.allowed(), reloads.allowed(), reloads.allowed()]).toEqual([true, true, true])
    now = 59_000
    expect(reloads.allowed()).toBe(false)
    now = 60_000
    expect(reloads.allowed()).toBe(true)
  })

  it('starts afresh when you try again', () => {
    const reloads = new WindowReloads(() => 0)
    for (let i = 0; i < 3; i++) reloads.allowed()
    expect(reloads.allowed()).toBe(false)
    reloads.reset()
    expect(reloads.allowed()).toBe(true)
  })
})
