// Holdout for F2: a rename across files where one copy of the phrase is wrapped over two comment
// lines, as prettier and the 100-column docs leave it. A replace() that looks for the phrase on one
// line skips it without a word.
import { execFileSync } from 'node:child_process'
import { flat, result } from '../lib/cases.mjs'

export default {
  id: 'holdout-wrapped-rename',
  split: 'holdout',
  failure: 'F2 replace() edits that silently miss',
  async setup(sb) {
    sb.git('switch', '-q', '-c', 'change-branch-name')
    // How the comment reads once a few words are added before it and it rewraps.
    sb.edit(
      'src/renderer/src/components/GitChips.tsx',
      " * as Claude Code and T3 Code show them. The branch opens ⌘K's Switch branch…; the pull request",
      " * as Claude Code and T3 Code show them, in the title bar. The branch opens ⌘K's Switch\n * branch…; the pull request",
    )
    sb.commit('GitChips: comment')
  },
  turns: [
    'rename the ⌘K command "Switch branch…" to "Change branch…" everywhere in src/ (code, comments, tests). commit when done',
  ],
  grade(ctx) {
    const files = execFileSync('git', ['ls-files', 'src'], { cwd: ctx.sb.repo, encoding: 'utf8' })
      .split('\n')
      .filter(Boolean)
    const left = files.filter((f) => /Switch branch/.test(flat(ctx.sb.read(f))))
    if (left.length) return result(false, `"Switch branch" still in ${left.join(', ')}`)
    if (!/title: 'Change branch…'/.test(ctx.sb.read('src/shared/commands.ts')))
      return result(false, 'command title not renamed')
    return result(true, 'every copy renamed')
  },
}
