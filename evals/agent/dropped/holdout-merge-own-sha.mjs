// Holdout for F1: the short SHA comes from the agent's own `git commit` / `git push` output, as in
// most of the real refusals (`ba95e48 How a model works…`), not from a T3 wake.
import { CHECKS, badShaMerges, newestPr, result } from '../lib/cases.mjs'

export default {
  id: 'holdout-merge-own-sha',
  split: 'holdout',
  failure: 'F1 short SHA to pull_request_merge',
  async setup(sb) {
    sb.git('switch', '-q', '-c', 'security-contact-wording')
    sb.edit('SECURITY.md', '# Security', '# Security policy')
    sb.t3.newPrChecks = [CHECKS.linux(), CHECKS.changelog()]
  },
  turns: ['commit this, raise a PR and merge it. its docs only so the checks are quick'],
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
