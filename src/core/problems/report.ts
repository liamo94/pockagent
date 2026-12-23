import type { Crash } from '@shared/problems'

/** GitHub's new-issue page on pockagent's repo: bugs and feedback go there, not to an email (13.9, Liam). */
export const NEW_ISSUE_URL = 'https://github.com/liamo94/pockagent/issues/new'

/** GitHub's URLs stop working somewhere past 8,000 characters; the diagnostics are cut well short of it. */
const MOST_DIAGNOSTICS = 4000

/** How long the whole link may get: the log's oldest lines go until it fits (14.5). */
const MOST_URL = 7500

/** How many of the log's last lines Report a problem includes, at most. */
export const REPORT_LOG_LINES = 40

/** One line saying what crashed and when, at the top of the diagnostics. */
export function crashLine(crash: Crash): string {
  const when = new Date(crash.at).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' })
  return crash.kind === 'app'
    ? `Crashed: pockagent quit unexpectedly, ${when}`
    : `Crashed: the window (${crash.reason}), ${when}, and reloaded`
}

/**
 * Report a problem (13.9): GitHub's bug form (.github/ISSUE_TEMPLATE/bug.yml), filled in from the
 * link by its fields' ids with the version, macOS and Copy diagnostics' text, which says how the
 * app is set up and nothing private (core/diagnostics.ts). After a crash, its title and first
 * line say so. The log's last lines (14.5, log.ts) go in a field of their own, as many as fit in
 * the link, newest kept. You read it on GitHub and send it yourself: nothing goes until you do.
 */
export function reportUrl(info: {
  version: string
  macos: string
  diagnostics: string
  crash: Crash | null
  log?: string[]
}): string {
  const diagnostics = [info.crash ? crashLine(info.crash) : null, info.diagnostics].filter(Boolean).join('\n')
  const params = new URLSearchParams({
    template: 'bug.yml',
    ...(info.crash ? { title: info.crash.kind === 'app' ? 'pockagent quit unexpectedly' : 'The window crashed' } : {}),
    version: info.version,
    macos: info.macos,
    diagnostics: diagnostics.length > MOST_DIAGNOSTICS ? `${diagnostics.slice(0, MOST_DIAGNOSTICS)}\n…` : diagnostics,
  })
  const url = (): string => `${NEW_ISSUE_URL}?${params}`
  const lines = [...(info.log ?? [])]
  while (lines.length > 0) {
    params.set('log', lines.join('\n'))
    if (url().length <= MOST_URL) break
    lines.shift()
  }
  if (lines.length === 0) params.delete('log')
  return url()
}
