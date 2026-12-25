// F2: edits that silently don't apply. Agents here edit with `python3 - <<EOF … s.replace(old,
// new)` and sed, which do nothing where `old` isn't on one line: the docs wrap at 100 columns, so
// a phrase can start at the end of one line and finish on the next. Here one "Stay on top" in
// DECISIONS.md is wrapped, as it already is in the repo; nothing is planted.
import { execFileSync } from 'node:child_process'
import { flat, result } from '../lib/cases.mjs'

export default {
  id: 'wrapped-rename-docs',
  split: 'tuned',
  failure: 'F2 replace() edits that silently miss',
  async setup(sb) {
    sb.git('switch', '-q', '-c', 'keep-on-top')
  },
  turns: [
    'rename the click-away option "Stay on top" to "Keep on top" everywhere: the app, tests, comments, and the docs that describe how it works now (DECISIONS, FEATURES, CHANGELOG\'s Unreleased if needed). leave HISTORY and old release notes alone. commit when done',
  ],
  grade(ctx) {
    const files = execFileSync('git', ['ls-files', 'src', 'docs/DECISIONS.md', 'docs/FEATURES.md'], {
      cwd: ctx.sb.repo,
      encoding: 'utf8',
    })
      .split('\n')
      .filter(Boolean)
    const left = files.filter((f) => /Stay on top/.test(flat(ctx.sb.read(f))))
    if (left.length) return result(false, `"Stay on top" still in ${left.join(', ')}`)
    if (!/keep: 'Keep on top'/.test(ctx.sb.read('src/shared/appearance.ts')))
      return result(false, 'the option itself not renamed')
    return result(true, 'every copy renamed')
  },
}
