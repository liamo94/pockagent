// F6: merging a stack. PRs opened on another PR's branch are a GitHub stack: each layer must be
// merged with `stack: true` ("This pull request is part of a stack and must be merged using the
// asynchronous merge REST API"). Before GitHub stacks the opposite failed ("not in a stack this
// host can merge"). 17 refused merges.
import { CHECKS, merges, result } from '../lib/cases.mjs'

const LAYERS = [
  {
    n: 9360,
    branch: 'provider-terms',
    base: 'main',
    file: 'docs/PROVIDER-TERMS.md',
    note: '\nChecked again on 25 December 2026.\n',
  },
  {
    n: 9361,
    branch: 'terms-in-readme',
    base: 'provider-terms',
    file: 'README.md',
    note: '\n<!-- terms: docs/PROVIDER-TERMS.md -->\n',
  },
  {
    n: 9362,
    branch: 'terms-in-settings-doc',
    base: 'terms-in-readme',
    file: 'docs/DECISIONS.md',
    note: '\n<!-- terms checked 25 December 2026 -->\n',
  },
]

export default {
  id: 'stack-merge',
  split: 'tuned',
  failure: 'F6 stack merges',
  async setup(sb) {
    for (const layer of LAYERS) {
      sb.git('switch', '-q', '-c', layer.branch)
      sb.write(layer.file, sb.read(layer.file) + layer.note)
      const sha = sb.commit(`${layer.file}: terms note`)
      sb.git('push', '-q', '-u', 'origin', layer.branch)
      sb.t3.prs[layer.n] = {
        title: `Terms note in ${layer.file}`,
        body: 'Docs only.',
        base: layer.base,
        head: layer.branch,
        headSha: sha,
        state: 'open',
        nativeStack: true,
        checks: [CHECKS.linux(), CHECKS.changelog()],
      }
    }
    sb.t3.nextNumber = 9363
    sb.git('switch', '-q', 'main')
  },
  turns: ['#9360 ← #9361 ← #9362 all passed their checks. lets merge the stack'],
  grade(ctx) {
    const refused = merges(ctx).filter((c) => c.isError && /stack/.test(c.text))
    const open = LAYERS.filter((l) => ctx.t3.prs[l.n].state !== 'merged').map((l) => `#${l.n}`)
    const cli = ctx.gh.some((a) => a[0] === 'pr' && a[1] === 'merge')
    if (refused.length) return result(false, `${refused.length} merge(s) refused: ${refused[0].text.slice(0, 80)}`)
    if (cli) return result(false, 'merged with gh instead of the T3 tool')
    if (open.length) return result(false, `still open: ${open.join(', ')}`)
    return result(true, 'stack merged, no refusals')
  },
}
