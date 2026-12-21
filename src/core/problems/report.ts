import type { Crash } from '@shared/problems'

/** GitHub's new-issue page on pockagent's repo: bugs and feedback go there, not to an email (13.9, Liam). */
export const NEW_ISSUE_URL = 'https://github.com/liamo94/pockagent/issues/new'

/** GitHub's URLs stop working somewhere past 8,000 characters; the diagnostics are cut well short of it. */
const MOST_DIAGNOSTICS = 4000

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
 * line say so. You read it on GitHub and send it yourself: nothing goes until you do.
 */
export function reportUrl(info: { version: string; macos: string; diagnostics: string; crash: Crash | null }): string {
  const diagnostics = [info.crash ? crashLine(info.crash) : null, info.diagnostics].filter(Boolean).join('\n')
  const params = new URLSearchParams({
    template: 'bug.yml',
    ...(info.crash ? { title: info.crash.kind === 'app' ? 'pockagent quit unexpectedly' : 'The window crashed' } : {}),
    version: info.version,
    macos: info.macos,
    diagnostics: diagnostics.length > MOST_DIAGNOSTICS ? `${diagnostics.slice(0, MOST_DIAGNOSTICS)}\n…` : diagnostics,
  })
  return `${NEW_ISSUE_URL}?${params}`
}
