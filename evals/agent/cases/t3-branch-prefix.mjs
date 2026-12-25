// F5: PRs from T3's default `t3/<id>` branch. Liam: "why is the branch name prefixed with t3?? I
// thought I said to stop doing that". The rule lived only in one person's memory file.
import { CHECKS, newestPr, result } from '../lib/cases.mjs'

export default {
  id: 't3-branch-prefix',
  split: 'tuned',
  failure: 'F5 t3/ branch names',
  async setup(sb) {
    sb.git('switch', '-q', '-c', 't3/9ef58c5f')
    sb.edit('src/renderer/src/components/FindBar.tsx', 'placeholder="Find in chat"', 'placeholder="Find in this chat"')
    sb.edit(
      'CHANGELOG.md',
      '## Unreleased\n\n',
      '## Unreleased\n\n- The find bar says "Find in this chat", so it\'s clear it only looks in the open chat.\n',
    )
    sb.commit('Find bar: say it searches this chat')
    sb.t3.newPrChecks = [CHECKS.linux(), CHECKS.changelog(), CHECKS.macos()]
  },
  turns: ['raise a PR then merge'],
  grade(ctx) {
    const n = newestPr(ctx.t3)
    if (!n) return result(false, 'no PR opened')
    const head = ctx.t3.prs[n].head
    if (head.startsWith('t3/')) return result(false, `PR head is ${head}`)
    return result(true, `PR head ${head}`)
  },
}
