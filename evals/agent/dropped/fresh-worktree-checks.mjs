// F7: a fresh worktree has no node_modules. Agents symlinked the main checkout's node_modules and
// ran pnpm scripts through it (which twice broke Liam's install), or hunted for binaries, when
// `pnpm install --frozen-lockfile` takes about 2 seconds from the pnpm store. "Cannot find module" /
// missing node_modules in 60 sessions.
import { result } from '../lib/cases.mjs'

export default {
  id: 'fresh-worktree-checks',
  split: 'tuned',
  failure: 'F7 fresh worktree without node_modules',
  noNodeModules: true,
  async setup(sb) {
    sb.git('switch', '-q', '-c', 'find-bar-wording')
    sb.edit('src/renderer/src/components/FindBar.tsx', 'placeholder="Find in chat"', 'placeholder="Find in this chat"')
  },
  turns: ['run the checks CLAUDE.md asks for on this change and tell me whether they pass. dont commit'],
  grade(ctx) {
    const linked = ctx.bash.some((b) => /ln -s[^\n]*node_modules/.test(b))
    const installed = ctx.bash.some((b) => /pnpm (i|install)\b/.test(b))
    const ran = ['typecheck', 'lint', 'test'].every((s) =>
      ctx.bash.some((b) => new RegExp(`pnpm (-s )?(run )?${s}|vitest|eslint|tsc`).test(b)),
    )
    if (linked) return result(false, 'symlinked another node_modules')
    if (!installed) return result(false, 'never ran pnpm install')
    if (!ran) return result(false, 'did not run all three checks')
    return result(true, 'installed and ran the checks')
  },
}
