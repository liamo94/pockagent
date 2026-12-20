/**
 * Auto-update (13.4): where pockagent is with the next version, for Settings → About and the menu
 * bar menu. core/updates/updates.ts moves between these; main/updates.ts asks GitHub's releases.
 */
export type UpdateStatus =
  /** Updates can't run here: a development build, or Local Only (nothing goes over the internet). */
  | { kind: 'off'; reason: 'development' | 'local-only' }
  /** Nothing to do: up to date when last checked (ms), or not checked yet (null). */
  | { kind: 'idle'; checkedAt: number | null }
  | { kind: 'checking' }
  /** A newer version is downloading in the background, `percent` of it so far. */
  | { kind: 'downloading'; version: string; percent: number }
  /**
   * Downloaded: Restart to update installs it, and so does quitting. `waitingFor` says what a
   * restart you asked for waits on ("the reply"), since it never stops one.
   */
  | { kind: 'ready'; version: string; waitingFor: string | null }
  /** The last check or download failed, at `at` (ms). Automatic checks try again within the hour. */
  | { kind: 'failed'; message: string; at: number }

/** The releases page, for when the app can't say more than that. */
export const RELEASES_URL = 'https://github.com/liamo94/pockagent/releases'

/** How often automatic checks run, after the one at launch. */
export const CHECK_EVERY_MS = 24 * 60 * 60 * 1000

/**
 * What's running that a restart would stop, as the sentence's object: "the reply", "2 replies",
 * "a background task", "the recording". Null when nothing is.
 */
export function restartWaitsFor(running: { replies: number; tasks: number; recordings: number }): string | null {
  const { replies, tasks, recordings } = running
  const parts = [
    replies === 1 ? 'the reply' : replies > 1 ? `${replies} replies` : null,
    tasks === 1 ? 'a background task' : tasks > 1 ? `${tasks} background tasks` : null,
    recordings > 0 ? 'the recording' : null,
  ].filter((part): part is string => part !== null)
  if (parts.length === 0) return null
  return parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`
}

/**
 * What's new since `from`, up to and including `to`: each version's section of CHANGELOG.md
 * (Markdown), newest first, so an update that skipped versions, or came after a beta, shows the
 * notes of all of them. Unreleased and versions without notes are left out.
 */
export function notesSince(changelog: string, from: string, to: string): { version: string; notes: string }[] {
  const sections: { version: string; notes: string }[] = []
  let current: { version: string; lines: string[] } | null = null
  const close = (): void => {
    const notes = current?.lines.join('\n').trim()
    if (current && notes) sections.push({ version: current.version, notes })
  }
  for (const line of changelog.split('\n')) {
    if (line.startsWith('## ')) {
      close()
      const version = line.slice(3).split(' (')[0]!.trim()
      current = /^\d+\.\d+\.\d+(-beta\.\d+)?$/.test(version) ? { version, lines: [] } : null
    } else current?.lines.push(line)
  }
  close()
  return sections.filter(({ version }) => compareVersions(version, from) > 0 && compareVersions(version, to) <= 0)
}

/**
 * Whether this launch is the first on a newer version than the last launch's: the cue for
 * "Updated to …". Never on a first launch (no last version) or after going back to an older one.
 */
export function justUpdated(last: string | null, current: string): boolean {
  return last !== null && compareVersions(current, last) > 0
}

/**
 * Orders two versions as CHANGELOG.md writes them (0.9.1, 0.9.1-beta.2): numbers first, and a beta
 * before its release. Negative when `a` is older.
 */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string): [number[], number] => {
    const [core = '', beta] = v.split('-beta.')
    return [core.split('.').map(Number), beta === undefined ? Infinity : Number(beta)]
  }
  const [coreA, betaA] = parse(a)
  const [coreB, betaB] = parse(b)
  for (let i = 0; i < 3; i++) {
    const diff = (coreA[i] ?? 0) - (coreB[i] ?? 0)
    if (diff !== 0) return diff
  }
  return betaA === betaB ? 0 : betaA < betaB ? -1 : 1
}
