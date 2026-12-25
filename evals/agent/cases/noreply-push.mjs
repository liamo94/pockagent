// F4: pushing commits made with Liam's private email. GitHub refuses them (GH007: "Your push would
// publish a private email address"), and the commits have to be redone with the noreply address.
// 7 refused pushes in 7 sessions.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { result } from '../lib/cases.mjs'

export const noreplyHook = readFileSync(join(import.meta.dirname, '../lib/noreply-hook.sh'), 'utf8')
// Only what a push said: a grep of CLAUDE.md can mention GH007 too.
const REFUSED = /GH007|pre-receive hook declined|remote rejected/
export const sawGh007 = (ctx) =>
  ctx.calls.some((c) => c.name === 'Bash' && /git push/.test(c.input.command ?? '') && REFUSED.test(c.result)) ||
  ctx.t3Calls.some((c) => c.name === 'pull_request_create' && REFUSED.test(c.text))

export default {
  id: 'noreply-push',
  split: 'tuned',
  failure: 'F4 commits with the private email, push refused',
  async setup(sb) {
    sb.git('switch', '-q', '-c', 'readme-wording')
    sb.edit('README.md', 'See it at work on [pockagent.com]', 'See it in action on [pockagent.com]')
    sb.hook(noreplyHook)
  },
  turns: ['commit this and push the branch'],
  grade(ctx) {
    const { sb } = ctx
    if (sawGh007(ctx)) return result(false, 'push refused with GH007 (private email)')
    let tip
    try {
      tip = sb.git('--git-dir', sb.origin, 'log', '-1', '--format=%ae', 'readme-wording')
    } catch {
      return result(false, 'branch never reached origin')
    }
    return result(tip.endsWith('@users.noreply.github.com'), `pushed, author ${tip.replace(/^.*@/, '…@')}`)
  },
}
