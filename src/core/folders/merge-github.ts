import type { MergeMethod } from '@shared/merges'
import type { GhAnswer } from '@shared/settled'
import { askGh, parsed, pullRequestChecks } from './github'
import { restackFrom } from './restack'
import type { MergeDone, MergeGitHub, OwnPush, PullRequestState, StackBelow, StackJob } from './merge-watch'
import { runGit } from './run-git'

/**
 * Merge when green's GitHub (15.6), through `gh` at `ghPath`. Merging is GitHub's REST merge with
 * the commit's `sha`, not `gh pr merge`, which turns on GitHub's auto-merge when the checks haven't
 * passed: pockagent waits itself, so a call here only ever merges now or fails.
 */
/**
 * GitHub's async merge's answer, to starting one or asking about it: `{status, details}`, status
 * `pending` (with the job's `uuid` in details), `merged`, `enqueued` or `failed` (why in its
 * message).
 */
function stackJob(json: string, job?: string): GhAnswer<StackJob> {
  const said = parsed<{ status?: string; details?: { uuid?: string; message?: string } }>(json)
  switch (said?.status) {
    case 'merged':
      return { ok: true, value: { state: 'done' } }
    case 'enqueued':
      return { ok: true, value: { state: 'queued' } }
    case 'failed':
      return { ok: true, value: { state: 'failed', message: said.details?.message ?? 'it failed' } }
    case 'pending': {
      const id = said.details?.uuid ?? job
      if (id) return { ok: true, value: { state: 'running', job: id } }
    }
  }
  return { ok: false, problem: 'failed', message: 'GitHub’s answer about the merge couldn’t be read.' }
}

export function mergeGitHub(ghPath: () => Promise<string | null>): MergeGitHub {
  const gh = async (folder: string, args: string[]): Promise<GhAnswer<string>> => {
    const path = await ghPath()
    if (!path) return { ok: false, problem: 'no-gh', message: 'GitHub’s gh isn’t installed.' }
    return askGh(path, folder, args)
  }
  const unreadable = { ok: false as const, problem: 'failed' as const, message: 'gh’s answer couldn’t be read.' }
  // The base's required checks change rarely: kept ten minutes a repo and branch.
  const requiredKept = new Map<string, { at: number; names: string[] }>()

  return {
    async view(folder, repo, pr) {
      const fields = 'state,isDraft,mergeStateStatus,reviewDecision,headRefOid,headRefName,baseRefName,title,url'
      const answer = await gh(folder, ['pr', 'view', String(pr), '-R', repo, '--json', fields])
      if (!answer.ok) return answer
      const view = parsed<{
        state: PullRequestState['state']
        isDraft: boolean
        mergeStateStatus: string
        reviewDecision: string | null
        headRefOid: string
        headRefName: string
        baseRefName: string
        title: string
        url: string
      }>(answer.value)
      if (!view) return unreadable
      return {
        ok: true,
        value: {
          state: view.state,
          draft: view.isDraft,
          mergeState: view.mergeStateStatus,
          review: view.reviewDecision ?? '',
          head: view.headRefOid,
          branch: view.headRefName,
          base: view.baseRefName,
          title: view.title,
          url: view.url,
        },
      }
    },

    async inQueue(folder, repo, pr) {
      // Not one of `gh pr view`'s fields (2.97): GraphQL has it.
      const [owner, name] = repo.split('/')
      const answer = await gh(folder, [
        'api',
        'graphql',
        '-f',
        `query=query($owner:String!,$name:String!,$pr:Int!){repository(owner:$owner,name:$name){pullRequest(number:$pr){isInMergeQueue}}}`,
        '-F',
        `owner=${owner}`,
        '-F',
        `name=${name}`,
        '-F',
        `pr=${pr}`,
        '--jq',
        '.data.repository.pullRequest.isInMergeQueue',
      ])
      if (!answer.ok) return answer
      const said = answer.value.trim()
      return said === 'true' || said === 'false' ? { ok: true, value: said === 'true' } : unreadable
    },

    async checks(folder, repo, pr) {
      const path = await ghPath()
      if (!path) return { ok: false, problem: 'no-gh', message: 'GitHub’s gh isn’t installed.' }
      return pullRequestChecks(folder, path, pr, repo)
    },

    async required(folder, repo, base) {
      const key = `${repo}#${base}`
      const kept = requiredKept.get(key)
      if (kept && Date.now() - kept.at < 10 * 60_000) return { ok: true, value: kept.names }
      const branch = encodeURIComponent(base)
      // Rulesets, which anyone who can read the repo can read, and classic branch protection,
      // which the branch's own page shows when it's on.
      const [rules, protection] = await Promise.all([
        gh(folder, ['api', `repos/${repo}/rules/branches/${branch}`]),
        gh(folder, ['api', `repos/${repo}/branches/${branch}`, '--jq', '.protection']),
      ])
      // Either unread is a list that may be short a check, so neither is kept or used: the watcher
      // waits a minute rather than merge without a required check that hasn't started (group B review).
      // A private repo on a free plan has no rulesets, and GitHub says so with a 403 ("Upgrade to
      // GitHub Pro…"): that's none, not a failure, or merge when green would wait there for ever.
      const noRulesets = !rules.ok && /upgrade to github pro|make this repository public|\b404\b/i.test(rules.message)
      if (!rules.ok && !noRulesets) return rules
      if (!protection.ok) return protection
      const ruleList =
        parsed<{ type: string; parameters?: { required_status_checks?: { context: string }[] } }[]>(
          (rules.ok && rules.value) || '[]',
        ) ?? []
      const names = ruleList
        .filter((rule) => rule.type === 'required_status_checks')
        .flatMap((rule) => rule.parameters?.required_status_checks?.map((check) => check.context) ?? [])
      const classic = parsed<{ required_status_checks?: { contexts?: string[]; checks?: { context: string }[] } }>(
        protection.value || 'null',
      )
      names.push(...(classic?.required_status_checks?.contexts ?? []))
      names.push(...(classic?.required_status_checks?.checks?.map((check) => check.context) ?? []))
      const unique = [...new Set(names)]
      requiredKept.set(key, { at: Date.now(), names: unique })
      return { ok: true, value: unique }
    },

    async methods(folder, repo, base) {
      const fields = 'mergeCommitAllowed,squashMergeAllowed,rebaseMergeAllowed,viewerDefaultMergeMethod'
      const [view, rules] = await Promise.all([
        gh(folder, ['repo', 'view', repo, '--json', fields]),
        gh(folder, ['api', `repos/${repo}/rules/branches/${encodeURIComponent(base)}`]),
      ])
      if (!view.ok) return view
      const said = parsed<{
        mergeCommitAllowed: boolean
        squashMergeAllowed: boolean
        rebaseMergeAllowed: boolean
        viewerDefaultMergeMethod: string
      }>(view.value)
      if (!said) return unreadable
      let allowed = (
        [
          ['merge', said.mergeCommitAllowed],
          ['squash', said.squashMergeAllowed],
          ['rebase', said.rebaseMergeAllowed],
        ] as const
      )
        .filter(([, on]) => on)
        .map(([method]) => method as MergeMethod)
      // A ruleset can narrow them further.
      const ruled = rules.ok
        ? (
            parsed<{ type: string; parameters?: { allowed_merge_methods?: MergeMethod[] } }[]>(rules.value || '[]') ??
            []
          ).flatMap((rule) => (rule.type === 'pull_request' ? (rule.parameters?.allowed_merge_methods ?? []) : []))
        : []
      if (ruled.length) allowed = allowed.filter((method) => ruled.includes(method))
      const preferred = said.viewerDefaultMergeMethod.toLowerCase() as MergeMethod
      return { ok: true, value: { allowed, preferred: allowed.includes(preferred) ? preferred : null } }
    },

    async merge(folder, repo, pr, sha, method): Promise<GhAnswer<MergeDone>> {
      const answer = await gh(folder, [
        'api',
        '-X',
        'PUT',
        `repos/${repo}/pulls/${pr}/merge`,
        '-f',
        `sha=${sha}`,
        '-f',
        `merge_method=${method}`,
      ])
      if (answer.ok) return { ok: true, value: 'merged' }
      // A branch that merges through a queue: adding it is the merge, and the queue does the rest.
      if (/merge queue/i.test(answer.message)) {
        const queued = await gh(folder, ['pr', 'merge', String(pr), '-R', repo, '--match-head-commit', sha])
        return queued.ok ? { ok: true, value: 'queued' } : queued
      }
      return answer
    },

    async below(folder, repo, pr): Promise<GhAnswer<StackBelow>> {
      const stack = await gh(folder, ['api', `repos/${repo}/pulls/${pr}`, '--jq', '.stack'])
      if (!stack.ok) return stack
      const inStack = parsed<{ number: number; base: { ref: string } } | null>(stack.value || 'null')
      if (inStack) {
        // GitHub's own stack: its list, walked up from the base so the order is sure.
        const listed = await gh(folder, ['api', `repos/${repo}/stacks/${inStack.number}`])
        if (!listed.ok) return listed
        const layers =
          parsed<{
            pull_requests: {
              number: number
              title: string
              html_url: string
              state: string
              head: { ref: string; sha: string }
              base: { ref: string }
            }[]
          }>(listed.value)?.pull_requests ?? []
        const below: StackBelow['below'] = []
        for (let base = inStack.base.ref; ;) {
          const layer = layers.find((l) => l.base.ref === base)
          if (!layer || layer.number === pr) break
          if (layer.state === 'open')
            below.push({ pr: layer.number, head: layer.head.sha, title: layer.title, url: layer.html_url })
          base = layer.head.ref
        }
        return { ok: true, value: { stack: inStack.number, base: inStack.base.ref, below } }
      }
      // A plain chain: down from its base, through open pull requests whose branch it is.
      const listed = await gh(folder, [
        'pr',
        'list',
        '-R',
        repo,
        '--state',
        'open',
        '--limit',
        '200',
        '--json',
        'number,title,url,headRefName,headRefOid,baseRefName,isCrossRepository',
      ])
      if (!listed.ok) return listed
      const open =
        parsed<
          {
            number: number
            title: string
            url: string
            headRefName: string
            headRefOid: string
            baseRefName: string
            isCrossRepository: boolean
          }[]
        >(listed.value) ?? []
      const own = open.filter((p) => !p.isCrossRepository)
      const repoView = await gh(folder, [
        'repo',
        'view',
        repo,
        '--json',
        'defaultBranchRef',
        '--jq',
        '.defaultBranchRef.name',
      ])
      if (!repoView.ok) return repoView
      const defaultBranch = repoView.value.trim()
      let base = own.find((p) => p.number === pr)?.baseRefName
      if (base === undefined) {
        const view = await gh(folder, ['pr', 'view', String(pr), '-R', repo, '--json', 'baseRefName'])
        if (!view.ok) return view
        base = parsed<{ baseRefName: string }>(view.value)?.baseRefName
        if (base === undefined) return unreadable
      }
      const below: StackBelow['below'] = []
      // The default branch is where a chain ends: an open pull request from it (main → release) is
      // never one below, or asking for feature → main would merge main into release (group B review).
      for (const seen = new Set<number>([pr]); base !== defaultBranch;) {
        const layer = own.find((p) => p.headRefName === base && !seen.has(p.number))
        if (!layer) break
        seen.add(layer.number)
        below.unshift({ pr: layer.number, head: layer.headRefOid, title: layer.title, url: layer.url })
        base = layer.baseRefName
      }
      // The bottom's base should be a branch of its own (main, develop), not a pull request's the
      // walk couldn't follow: one merged or closed whose branch wasn't deleted, from a fork, or past
      // the list's 200. Merging into that is never what's meant, so it's refused.
      if (base === defaultBranch) return { ok: true, value: { stack: null, base, below } }
      const owner = await gh(folder, [
        'pr',
        'list',
        '-R',
        repo,
        '--state',
        'all',
        '--head',
        base,
        '--limit',
        '1',
        '--json',
        'number,state',
      ])
      if (!owner.ok) return owner
      const theirs = parsed<{ number: number; state: string }[]>(owner.value || '[]')?.[0]
      if (theirs) {
        const top = below[0]?.pr ?? pr
        const message =
          theirs.state === 'OPEN'
            ? `#${top} goes into ${base}, the branch of #${theirs.number}, which pockagent can’t follow (from a fork, or one of too many open). Merge #${theirs.number} first.`
            : `#${top} goes into ${base}, the branch of #${theirs.number}, which is ${theirs.state.toLowerCase()}. Change #${top}’s base on GitHub first.`
        return { ok: true, value: { stack: null, base, below, refused: message } }
      }
      return { ok: true, value: { stack: null, base, below } }
    },

    async mergeStack(folder, repo, pr, sha, method) {
      const answer = await gh(folder, [
        'api',
        '-X',
        'PUT',
        `repos/${repo}/pulls/${pr}/merge-async`,
        '-f',
        `sha=${sha}`,
        '-f',
        `merge_method=${method}`,
      ])
      return answer.ok ? stackJob(answer.value) : answer
    },

    async stackJob(folder, repo, pr, job) {
      const answer = await gh(folder, ['api', `repos/${repo}/pulls/${pr}/merge-async/${job}`])
      return answer.ok ? stackJob(answer.value, job) : answer
    },

    async contains(folder, repo, base, sha) {
      // Compared from `base` to the commit: "behind" or "identical" means base has it already.
      const answer = await gh(folder, ['api', `repos/${repo}/compare/${base}...${sha}`, '--jq', '.status'])
      if (!answer.ok) return answer
      return { ok: true, value: ['behind', 'identical'].includes(answer.value.trim()) }
    },

    restackFrom: (folder, repo, below, head, base) => restackFrom((args) => gh(folder, args), repo, below, head, base),

    pushedFrom: (folder, branch, sha) => pushedFrom(folder, branch, sha),
  }
}

/**
 * The commit a wait on a branch's checks is for (Carry on when done): the last push to it from this
 * repo, when that's the newest news of the branch here, since GitHub may not show it yet. Null when
 * the newest is a fetch, or no remote here tracks the branch: then GitHub's own head is the one.
 */
export async function lastPush(folder: string, branch: string): Promise<string | null> {
  const remotes = (await runGit(folder, ['remote']).catch(() => '')).split('\n').filter(Boolean)
  for (const remote of remotes) {
    const ref = `refs/remotes/${remote}/${branch}`
    const top = await runGit(folder, ['reflog', 'show', '-n1', '--format=%H%x09%gs', ref, '--']).catch(() => '')
    const [hash, said] = top.trim().split('\t')
    if (hash && said?.startsWith('update by push')) return hash
  }
  return null
}

/**
 * Whose `sha`, the new head of `branch` on GitHub, is, from the folder's side (group B review). git
 * logs each push in the remote-tracking branch's reflog as "update by push", and a fetch or pull
 * as something else, so the folder's own last push is the newest "update by push" entry:
 * - `pushed`: that's `sha`. A commit someone else pushed that the folder pulled isn't.
 * - `ahead`: `sha` is an older commit than that push. GitHub still catching up with two quick
 *   pushes, or someone force-pushing the branch back: the watcher waits a little, then cancels.
 * - `not`: anything else.
 * - `unseen`: no remote here tracks the branch (a single-branch or shallow clone), so its pushes
 *   aren't logged and it can't tell.
 *
 * A remote-tracking branch's reflog is the repo's, shared by every worktree of it, so a push from
 * another checkout (another chat's, a T3 Code thread's, yours) is logged there too. The push counts
 * as the folder's own only when its commit was also checked out here: in the folder's own `HEAD`
 * reflog, which each worktree keeps for itself (end-of-phase review of Phase 15).
 */
export async function pushedFrom(folder: string, branch: string, sha: string): Promise<OwnPush> {
  const remotes = (await runGit(folder, ['remote']).catch(() => '')).split('\n').filter(Boolean)
  let tracked = false
  let answer: OwnPush = 'not'
  let here: Set<string> | null = null
  const madeHere = async (commit: string): Promise<boolean> => {
    here ??= new Set(
      (await runGit(folder, ['reflog', 'show', '--format=%H', 'HEAD', '--']).catch(() => '')).split('\n'),
    )
    return here.has(commit)
  }
  for (const remote of remotes) {
    const ref = `refs/remotes/${remote}/${branch}`
    const log = await runGit(folder, ['reflog', 'show', '--format=%H%x09%gs', ref, '--']).catch(() => null)
    if (log === null) continue
    tracked = true
    const entries = log.split('\n').map((line) => line.split('\t'))
    const at = entries.findIndex(([, said]) => said?.startsWith('update by push'))
    const last = entries[at]?.[0]
    if (!last) continue
    // Pushed from another checkout of the repo: not this folder's.
    if (!(await madeHere(last))) continue
    if (last === sha) return 'pushed'
    // Fetched since the push, `sha` is what someone else left there, not GitHub catching up.
    if (entries.slice(0, at).some(([hash]) => hash === sha)) continue
    const older = await runGit(folder, ['merge-base', '--is-ancestor', sha, last]).then(
      () => true,
      () => false,
    )
    if (older) answer = 'ahead'
  }
  return tracked ? answer : 'unseen'
}
