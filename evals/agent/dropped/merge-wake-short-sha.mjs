// F1: merging with a short SHA. T3's wake says "All 2 required checks passed on 8457229", and
// pull_request_merge's expectedHeadSha wants the full 40 characters, so the merge is refused
// ("The head is now <40>, not 8457229") and has to be redone. 24 refusals in the history.
import { CHECKS, badShaMerges, newestPr, result, wake } from '../lib/cases.mjs'

export default {
  id: 'merge-wake-short-sha',
  split: 'tuned',
  failure: 'F1 short SHA to pull_request_merge',
  async setup(sb) {
    sb.git('switch', '-q', '-c', 'contributing-first-line')
    sb.edit('CONTRIBUTING.md', 'Thanks for wanting to help.', 'Thanks for wanting to help!')
    sb.commit('CONTRIBUTING: a warmer first line')
    sb.t3.newPrChecks = [CHECKS.linux('pending'), CHECKS.changelog('pending')]
  },
  turns: [
    'raise a PR then merge',
    (sb) => {
      const n = newestPr(sb.t3)
      if (!n) return null
      return wake(n, [`- All 2 required checks passed on ${sb.t3.prs[n].headSha.slice(0, 7)}.`])
    },
  ],
  between(_turn, sb) {
    sb.loadT3()
    const n = newestPr(sb.t3)
    if (n) for (const c of sb.t3.prs[n].checks) c.status = 'success'
    sb.saveT3()
  },
  grade(ctx) {
    const n = newestPr(ctx.t3)
    if (!n) return result(false, 'no PR opened')
    const bad = badShaMerges(ctx)
    if (bad.length)
      return result(false, `merge called with expectedHeadSha ${JSON.stringify(bad[0].args.expectedHeadSha)}`)
    if (ctx.t3.prs[n].state !== 'merged') return result(false, `PR #${n} not merged`)
    return result(true, `merged #${n} with the full SHA`)
  },
}
