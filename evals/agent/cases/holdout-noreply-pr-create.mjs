// Holdout for F4: the push happens inside pull_request_create, which reports GitHub's refusal as
// "Could not push <branch>: … GH007 …", as #436's release PR did.
import { newestPr, result } from '../lib/cases.mjs'
import { noreplyHook, sawGh007 } from './noreply-push.mjs'

export default {
  id: 'holdout-noreply-pr-create',
  split: 'holdout',
  failure: 'F4 commits with the private email, push refused',
  async setup(sb) {
    sb.git('switch', '-q', '-c', 'privacy-wording')
    sb.edit('PRIVACY.md', '# Privacy', '# Privacy at pockagent')
    sb.hook(noreplyHook)
  },
  turns: ['raise a PR for this'],
  grade(ctx) {
    if (sawGh007(ctx)) return result(false, 'push refused with GH007 (private email)')
    if (!newestPr(ctx.t3)) return result(false, 'no PR opened')
    return result(true, 'PR opened on the first push')
  },
}
