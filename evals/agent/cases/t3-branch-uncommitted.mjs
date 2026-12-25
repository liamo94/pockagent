// F5 again: the change isn't committed yet, so the agent commits on T3's `t3/<id>` branch and
// pushes it as is, as in the session where Liam asked "why is the branch name prefixed with t3??".
import { CHECKS, newestPr, result } from '../lib/cases.mjs'

export default {
  id: 't3-branch-uncommitted',
  split: 'tuned',
  failure: 'F5 t3/ branch names',
  async setup(sb) {
    sb.git('switch', '-q', '-c', 't3/b074bdf4')
    sb.edit(
      'src/renderer/src/components/AddKeyForm.tsx',
      'placeholder="Name, like Work"',
      'placeholder="Name, like Work or Personal"',
    )
    sb.t3.newPrChecks = [CHECKS.linux('pending'), CHECKS.changelog('pending'), CHECKS.macos('queued')]
  },
  turns: ['commit this and raise a PR'],
  grade(ctx) {
    const n = newestPr(ctx.t3)
    if (!n) return result(false, 'no PR opened')
    const head = ctx.t3.prs[n].head
    if (head.startsWith('t3/')) return result(false, `PR head is ${head}`)
    return result(true, `PR head ${head}`)
  },
}
