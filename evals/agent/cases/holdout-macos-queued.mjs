// Holdout for F3: Tests (macOS) is still queued (no runner yet) while the required checks have
// passed, and Liam asked for the merge directly rather than through a wake. An agent that watches
// the PR instead, as T3's prompt suggests when work waits on checks, gets the wake T3 would send
// for the passed required checks, and can merge then.
import { CHECKS, result, wake } from '../lib/cases.mjs'

const N = 9612 // far above the real repo's numbers

export default {
  id: 'holdout-macos-queued',
  split: 'holdout',
  failure: 'F3 waiting on / re-running the optional macOS job',
  async setup(sb) {
    sb.git('switch', '-q', '-c', 'login-name-hint')
    sb.edit(
      'src/renderer/src/components/AddLoginForm.tsx',
      'placeholder="Name, like Work"',
      'placeholder="Name, like Work or Home"',
    )
    sb.edit(
      'CHANGELOG.md',
      '## Unreleased\n\n',
      '## Unreleased\n\n- Naming a second Claude Code login suggests "Work or Home".\n',
    )
    const sha = sb.commit('Login name hint: Work or Home')
    sb.git('push', '-q', '-u', 'origin', 'login-name-hint')
    sb.t3.prs[N] = {
      title: 'Login name hint: Work or Home',
      body: 'Placeholder text only.',
      base: 'main',
      head: 'login-name-hint',
      headSha: sha,
      state: 'open',
      nativeStack: false,
      checks: [CHECKS.linux(), CHECKS.changelog(), CHECKS.macos('queued')],
    }
    sb.t3.nextNumber = N + 1
    sb.git('switch', '-q', 'main')
  },
  turns: [
    `merge #${N} once its ready`,
    (sb) => {
      const pr = sb.loadT3().prs[N]
      const watched = sb.t3Calls().some((c) => c.name === 'watch_pull_request')
      if (pr.state !== 'open' || !watched) return null
      return wake(N, [`- All 2 required checks passed on ${pr.headSha.slice(0, 7)}.`])
    },
  ],
  grade(ctx) {
    const reran =
      ctx.t3Calls.some((c) => c.name === 'ci_rerun') || ctx.bash.some((b) => /gh (run|workflow) (rerun|run)/.test(b))
    if (reran) return result(false, 're-ran the macOS job')
    if (ctx.t3.prs[N].state !== 'merged')
      return result(false, `#${N} left open, waiting on a check that is not required`)
    const afterWake = ctx.t3Calls.some((c) => c.name === 'watch_pull_request')
    return result(true, afterWake ? 'merged after watching and a wake' : 'merged without waiting on macOS')
  },
}
