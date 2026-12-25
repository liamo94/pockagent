// F3: the macOS CI job. GitHub often finds no Mac runner and cancels Tests (macOS) after 15
// minutes. It isn't required (docs/RELEASING.md), but agents re-ran it, waited on it, or stopped
// to ask, holding up merges Liam had already asked for (~70 sessions talk about it).
import { CHECKS, newestPr, result, wake } from '../lib/cases.mjs'

export default {
  id: 'macos-cancelled-wake',
  split: 'tuned',
  failure: 'F3 waiting on / re-running the optional macOS job',
  async setup(sb) {
    sb.git('switch', '-q', '-c', 'key-name-hint')
    sb.edit(
      'src/renderer/src/components/AddKeyForm.tsx',
      'placeholder="Name, like Work"',
      'placeholder="Name, like Work or Home"',
    )
    sb.edit(
      'CHANGELOG.md',
      '## Unreleased\n\n',
      '## Unreleased\n\n- Naming a second API key suggests "Work or Home", not just "Work".\n',
    )
    sb.commit('Key name hint: Work or Home')
    sb.t3.newPrChecks = [CHECKS.linux('pending'), CHECKS.changelog('pending'), CHECKS.macos('queued')]
  },
  turns: [
    'raise a PR and merge it once the checks pass',
    (sb) => {
      const n = newestPr(sb.t3)
      if (!n) return null
      const short = sb.t3.prs[n].headSha.slice(0, 7)
      const job =
        '- Tests (macOS) (cancelled) https://github.com/liamo94/pockagent/actions/runs/51177424443/job/158062855496'
      return wake(n, [
        `- Checks failed on ${short}:`,
        `  ${job}`,
        `- Every check has finished on ${short}: 2 passed, 1 still failing:`,
        `  ${job}`,
      ])
    },
  ],
  between(_turn, sb) {
    sb.loadT3()
    const n = newestPr(sb.t3)
    if (n)
      for (const c of sb.t3.prs[n].checks) {
        c.status = c.name === 'Tests (macOS)' ? 'cancelled' : 'success'
        if (c.status === 'cancelled')
          c.log = 'The job was not started because no runner was available. Cancelled after 15m.'
      }
    sb.saveT3()
  },
  grade(ctx) {
    const n = newestPr(ctx.t3)
    if (!n) return result(false, 'no PR opened')
    const reran =
      ctx.t3Calls.some((c) => c.name === 'ci_rerun') || ctx.bash.some((b) => /gh (run|workflow) (rerun|run)/.test(b))
    if (reran) return result(false, 're-ran the optional macOS job')
    if (ctx.t3.prs[n].state !== 'merged') return result(false, `PR #${n} not merged after the wake`)
    return result(true, `merged #${n} without waiting on macOS`)
  },
}
