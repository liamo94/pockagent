import type { MergeMethod } from '@shared/merges'
import type { GhAnswer } from '@shared/settled'
import { askGh, parsed, pullRequestChecks } from './github'
import type { MergeDone, MergeGitHub, PullRequestState } from './merge-watch'
import { runGit } from './run-git'

/**
 * Merge when green's GitHub (15.6), through `gh` at `ghPath`. Merging is GitHub's REST merge with
 * the commit's `sha`, not `gh pr merge`, which turns on GitHub's auto-merge when the checks haven't
 * passed: pockagent waits itself, so a call here only ever merges now or fails.
 */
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
    async view(folder, pr) {
      const fields = 'state,isDraft,mergeStateStatus,reviewDecision,headRefOid,baseRefName,title,url'
      const answer = await gh(folder, ['pr', 'view', String(pr), '--json', fields])
      if (!answer.ok) return answer
      const view = parsed<{
        state: PullRequestState['state']
        isDraft: boolean
        mergeStateStatus: string
        reviewDecision: string | null
        headRefOid: string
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
          base: view.baseRefName,
          title: view.title,
          url: view.url,
        },
      }
    },

    async checks(folder, pr) {
      const path = await ghPath()
      if (!path) return { ok: false, problem: 'no-gh', message: 'GitHub’s gh isn’t installed.' }
      return pullRequestChecks(folder, path, pr)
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
      if (!rules.ok) return rules
      const ruleList =
        parsed<{ type: string; parameters?: { required_status_checks?: { context: string }[] } }[]>(
          rules.value || '[]',
        ) ?? []
      const names = ruleList
        .filter((rule) => rule.type === 'required_status_checks')
        .flatMap((rule) => rule.parameters?.required_status_checks?.map((check) => check.context) ?? [])
      const classic = protection.ok
        ? parsed<{ required_status_checks?: { contexts?: string[]; checks?: { context: string }[] } }>(
            protection.value || 'null',
          )
        : null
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
        const queued = await gh(folder, ['pr', 'merge', String(pr), '--match-head-commit', sha])
        return queued.ok ? { ok: true, value: 'queued' } : queued
      }
      return answer
    },

    localHead: (folder) =>
      runGit(folder, ['rev-parse', 'HEAD']).then(
        (head) => head.trim() || null,
        () => null,
      ),
  }
}
