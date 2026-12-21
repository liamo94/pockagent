import { CHECK_EVERY_MS, type UpdateStatus } from '@shared/updates'

/**
 * Where new versions come from: GitHub's releases through electron-updater, in main/updates.ts.
 * It downloads a newer version as soon as it finds one.
 */
export interface UpdateFeed {
  /**
   * Asks for a version newer than this one, betas included or not. Null when there's none;
   * otherwise its version, and `downloaded`, which settles once it's ready to install.
   */
  check(betas: boolean): Promise<{ version: string; downloaded: Promise<unknown> } | null>
  /** How far a download has got, 0 to 100. */
  onProgress(listener: (percent: number) => void): void
  /** Quits, installs the downloaded version and opens pockagent again. */
  install(): void
}

export interface UpdatesOptions {
  feed: UpdateFeed
  /** False for a development build, which Squirrel can't update: updates stay off. */
  installed: boolean
  /** The settings that steer it: automatic checks, betas, and Local Only, which stops them. */
  prefs: () => { auto: boolean; betas: boolean; localOnly: boolean }
  /** What a restart would stop right now ("the reply"), or null (shared/updates.ts restartWaitsFor). */
  running: () => string | null
  /**
   * When the last check that worked ended (ms): nothing newer, or a newer version downloaded. Kept
   * in state.json, so the daily check keeps its rhythm across relaunches.
   */
  checkedAt: { get(): number | null; set(at: number): void }
  onChange: (status: UpdateStatus) => void
  now?: () => number
}

/** The check at launch waits this long, so it doesn't compete with starting up. */
export const LAUNCH_DELAY_MS = 10_000
/** How often it looks whether a check is due: one a day, or within the hour after one failed. */
const TICK_MS = 60 * 60 * 1000

/**
 * Auto-update (13.4). It checks at launch and once a day (while Check for updates automatically is
 * on, and never in Local Only), downloads quietly, then waits for you: Restart to update in the
 * menu bar menu and Settings → About, or quitting, installs it. A restart never stops a reply, a
 * background task or a recording: it waits until they're done.
 */
export class Updates {
  private status: UpdateStatus
  private checking: Promise<UpdateStatus> | null = null
  private restartWanted = false
  private launch: ReturnType<typeof setTimeout> | undefined
  private ticker: ReturnType<typeof setInterval> | undefined
  private readonly now: () => number

  constructor(private options: UpdatesOptions) {
    this.now = options.now ?? Date.now
    this.status = { kind: 'idle', checkedAt: options.checkedAt.get() }
    options.feed.onProgress((percent) => {
      if (this.status.kind !== 'downloading' || Math.floor(percent) === this.status.percent) return
      this.set({ ...this.status, percent: Math.floor(percent) })
    })
  }

  /** What Settings and the menu show. Off wins over everything but a downloaded version, which installs offline. */
  current(): UpdateStatus {
    if (!this.options.installed) return { kind: 'off', reason: 'development' }
    if (this.status.kind === 'ready') return this.status
    if (this.options.prefs().localOnly) return { kind: 'off', reason: 'local-only' }
    return this.status
  }

  /** The check at launch, then one each day. */
  start(): void {
    if (!this.options.installed) return
    this.launch = setTimeout(() => {
      if (this.automatic()) void this.check()
    }, LAUNCH_DELAY_MS)
    this.ticker = setInterval(() => {
      if (this.automatic() && this.due()) void this.check()
    }, TICK_MS)
  }

  stop(): void {
    clearTimeout(this.launch)
    clearInterval(this.ticker)
  }

  /**
   * Asks for a newer version now, and downloads it if there's one. Check for updates calls it, so it
   * runs whether automatic checks are on or not; only Local Only and a development build stop it.
   */
  check(): Promise<UpdateStatus> {
    if (this.current().kind === 'off') return Promise.resolve(this.current())
    if (this.status.kind === 'ready' || this.status.kind === 'downloading') return Promise.resolve(this.status)
    this.checking ??= this.run().finally(() => (this.checking = null))
    return this.checking
  }

  /**
   * After a settings change. Turning betas on looks for one at once; turning off Local Only or
   * turning on automatic checks starts the daily rhythm where it left off.
   */
  settingsChanged(before: { auto: boolean; betas: boolean; localOnly: boolean }): void {
    const now = this.options.prefs()
    this.options.onChange(this.current())
    if (!this.options.installed || now.localOnly) return
    if (now.betas && !before.betas) void this.check()
    else if (this.automatic() && this.due()) void this.check()
  }

  /**
   * Restart to update. Installs at once when nothing is running; otherwise waits for it, saying
   * what it waits for, and installs when `runningChanged` finds everything done.
   */
  restart(): UpdateStatus {
    if (this.status.kind !== 'ready') return this.current()
    const waitingFor = this.options.running()
    if (!waitingFor) {
      // Not wanted any more, should installing not quit: a later reply mustn't set it off.
      this.restartWanted = false
      this.options.feed.install()
      return this.status
    }
    this.restartWanted = true
    this.set({ ...this.status, waitingFor })
    return this.status
  }

  /** Changing your mind while a restart waits: it installs when you quit instead. */
  cancelRestart(): void {
    this.restartWanted = false
    if (this.status.kind === 'ready' && this.status.waitingFor) this.set({ ...this.status, waitingFor: null })
  }

  /** A reply, task or recording started or ended: a waiting restart goes once nothing is left. */
  runningChanged(): void {
    if (!this.restartWanted || this.status.kind !== 'ready') return
    const waitingFor = this.options.running()
    if (!waitingFor) {
      this.restartWanted = false
      this.options.feed.install()
    } else if (waitingFor !== this.status.waitingFor) this.set({ ...this.status, waitingFor })
  }

  private automatic(): boolean {
    const { auto, localOnly } = this.options.prefs()
    return auto && !localOnly
  }

  /**
   * A day since the last check that worked, or none yet. A failed check or download leaves that
   * time as it was, so it's tried again within the hour.
   */
  private due(): boolean {
    const checkedAt = this.options.checkedAt.get()
    return checkedAt === null || this.now() - checkedAt >= CHECK_EVERY_MS
  }

  private async run(): Promise<UpdateStatus> {
    this.set({ kind: 'checking' })
    try {
      const found = await this.options.feed.check(this.options.prefs().betas)
      if (!found) {
        const at = this.now()
        this.options.checkedAt.set(at)
        this.set({ kind: 'idle', checkedAt: at })
        return this.status
      }
      this.set({ kind: 'downloading', version: found.version, percent: 0 })
      await found.downloaded
      this.options.checkedAt.set(this.now())
      this.set({ kind: 'ready', version: found.version, waitingFor: null })
    } catch (error) {
      this.set({ kind: 'failed', message: updateError(error), at: this.now() })
    }
    return this.status
  }

  private set(status: UpdateStatus): void {
    this.status = status
    this.options.onChange(this.current())
  }
}

/** A failed check or download as one sentence for Settings → About. */
export function updateError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error)
  const code = (error as { code?: unknown } | null)?.code
  if (/ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED|ERR_NAME_NOT_RESOLVED|ENOTFOUND/.test(text))
    return 'You’re offline.'
  if (code === 'ERR_UPDATER_NO_PUBLISHED_VERSIONS') return 'There are no releases on GitHub yet.'
  // electron-updater says this for any failed answer from GitHub's latest release, not only a 404.
  if (code === 'ERR_UPDATER_LATEST_VERSION_NOT_FOUND')
    return /HttpError: 404\b/.test(text) ? 'There are no releases on GitHub yet.' : 'GitHub didn’t answer.'
  if (code === 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND') return 'The newest release on GitHub is missing its update files.'
  // Squirrel can't replace an app on the dmg, or one macOS runs from a temporary copy because it was
  // never moved out of Downloads.
  if (/read-only volume|translocat/i.test(text)) return 'Move pockagent to your Applications folder to update it.'
  const first = text.split('\n')[0]!.trim()
  return first ? `GitHub didn’t answer: ${first}` : 'GitHub didn’t answer.'
}
