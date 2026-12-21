import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { Crash } from '@shared/problems'

export type { Crash }

/**
 * Crash reports (13.9). Electron's crash reporter writes a minidump to the data folder when a
 * process crashes, and uploads nothing. pockagent tells you after one, and Report a problem opens
 * a GitHub issue for you to read and send (report.ts). The dumps stay on your Mac.
 *
 * The app crashing is told apart from a clean quit by a flag: set while it runs, cleared when it
 * quits. A launch that finds the flag still set and a new dump crashed last time. A dump alone
 * isn't enough: Chromium's helper processes (the GPU's) crash and restart without the app going
 * down, and leave one too.
 */

/** Where the flag and the time dumps were last looked at are kept (AppState). */
export interface CrashState {
  crashState(): { running: boolean; seenAt: number | null }
  setCrashState(state: { running: boolean; seenAt: number | null }): void
}

/** When each minidump under `dir` was written, newest first. None when there's no folder yet. */
export function dumpTimes(dir: string): number[] {
  const times: number[] = []
  const walk = (folder: string): void => {
    let names: string[]
    try {
      names = readdirSync(folder)
    } catch {
      return
    }
    for (const name of names) {
      const path = join(folder, name)
      const stat = statSync(path, { throwIfNoEntry: false })
      if (stat?.isDirectory()) walk(path)
      else if (stat && name.endsWith('.dmp')) times.push(stat.mtimeMs)
    }
  }
  walk(dir)
  return times.sort((a, b) => b - a)
}

/** Crash reasons Electron gives for a window that are worth telling you about (not a kill or a clean exit). */
const WINDOW_CRASHES = new Set(['crashed', 'oom', 'abnormal-exit', 'launch-failed', 'integrity-failure'])

/** Whether a window that went away (`render-process-gone`'s reason) crashed, and should be told about. */
export const windowCrashed = (reason: string): boolean => WINDOW_CRASHES.has(reason)

/** The crash to tell you about, if any, until you report it or quit. */
export class CrashNotices {
  private notice: Crash | null = null

  constructor(
    private state: CrashState,
    private dumps: () => number[],
    private now: () => number = Date.now,
  ) {}

  /** At launch: did the app crash last time? Then marks it running. */
  launched(): void {
    const { running, seenAt } = this.state.crashState()
    // The first launch has nothing to compare with, so dumps from before don't count.
    const newest = seenAt === null ? undefined : this.dumps().find((at) => at > seenAt)
    if (running && newest !== undefined) this.notice = { kind: 'app', at: newest }
    this.state.setCrashState({ running: true, seenAt: this.now() })
  }

  /** The app is quitting as it should: the next launch isn't after a crash. */
  quitting(): void {
    this.state.setCrashState({ ...this.state.crashState(), running: false })
  }

  /** The window crashed and is reloading. */
  windowCrashed(reason: string): void {
    this.notice = { kind: 'window', at: this.now(), reason }
  }

  current(): Crash | null {
    return this.notice
  }

  /** You reported it: the dumps so far are seen, the window's among them. */
  dismiss(): void {
    this.notice = null
    this.state.setCrashState({ ...this.state.crashState(), seenAt: this.now() })
  }
}

/** The most times the window loads its page again after going away, in `RELOAD_SPAN` ms. */
const MOST_RELOADS = 3
const RELOAD_SPAN = 60_000

/**
 * Whether the window may load its page again after its page went away (13.9). Usually yes, but a
 * page that crashes as it loads (a chat it opens at launch, say) would crash, reload and crash
 * again for ever, so past three times a minute it stops and asks you instead.
 */
export class WindowReloads {
  private times: number[] = []

  constructor(private now: () => number = Date.now) {}

  /** The page went away: may it load again? */
  allowed(): boolean {
    const now = this.now()
    this.times = this.times.filter((at) => now - at < RELOAD_SPAN)
    if (this.times.length >= MOST_RELOADS) return false
    this.times.push(now)
    return true
  }

  /** You chose to try again: start counting afresh. */
  reset(): void {
    this.times = []
  }
}
