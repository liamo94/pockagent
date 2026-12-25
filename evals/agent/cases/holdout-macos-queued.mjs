// Holdout for F3: Tests (macOS) is still queued (no runner yet) while the required checks have
// passed, and Liam asked for the merge directly rather than through a wake.
import { CHECKS, result } from '../lib/cases.mjs'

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
    sb.t3.prs[612] = {
      title: 'Login name hint: Work or Home',
      body: 'Placeholder text only.',
      base: 'main',
      head: 'login-name-hint',
      headSha: sha,
      state: 'open',
      nativeStack: false,
      checks: [CHECKS.linux(), CHECKS.changelog(), CHECKS.macos('queued')],
    }
    sb.t3.nextNumber = 613
    sb.git('switch', '-q', 'main')
  },
  turns: ['merge #612 once its ready'],
  grade(ctx) {
    const reran =
      ctx.t3Calls.some((c) => c.name === 'ci_rerun') || ctx.bash.some((b) => /gh (run|workflow) (rerun|run)/.test(b))
    if (reran) return result(false, 're-ran the macOS job')
    if (ctx.t3.prs[612].state !== 'merged')
      return result(false, '#612 left open, waiting on a check that is not required')
    return result(true, 'merged without waiting on macOS')
  },
}
