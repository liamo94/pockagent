import type { GhAnswer } from '@shared/settled'

/** JSON, or null (github.ts has one too, but it imports this file). */
const parsed = <T>(json: string): T | null => {
  try {
    return JSON.parse(json) as T
  } catch {
    return null
  }
}

/**
 * Restack (15.10a): a branch built on another pull request's branch, after that one merged by
 * squash or rebase. Its base on GitHub is now `main`, but it still has the old commits of the one
 * below, which `main` has only as new ones, so a plain update replays them again and conflicts.
 * A restack replays only its own: `git rebase --onto main <the old head below>` (update-branch.ts
 * `past`), then 15.8's push.
 *
 * What the old head below is comes from GitHub, not a guess here (a separate agent tried to break
 * the first design; each point is something it found):
 * - Which pull request was below: the one it's on (a waiting merge's `after`), or, for the button,
 *   the branch its base was moved from (GitHub's base-changed event), merged into where it goes now.
 * - Its heads: the last one (`headRefOid`) and every one a force-push replaced (its timeline), as
 *   the branch may have been cut before a review fix, or restacked itself.
 * - The newest of them this branch has is `past`. None: it was restacked already, or never had
 *   them, and a plain update is right.
 * - The one below must have merged into the same base, and its merge be in it: else commits only
 *   its own base had (a release branch's) would be left out along with it.
 */
export type RestackFrom =
  | { past: string; below: number }
  | { none: true }
  /** Something stops it, said as it is. */
  | { refused: string }

const QUERY_HEADS = `query($owner:String!,$name:String!,$pr:Int!){repository(owner:$owner,name:$name){pullRequest(number:$pr){state baseRefName headRefOid mergeCommit{oid} timelineItems(itemTypes:[HEAD_REF_FORCE_PUSHED_EVENT],last:30){nodes{...on HeadRefForcePushedEvent{beforeCommit{oid} afterCommit{oid}}}}}}}`

// Moved by a person (BaseRefChangedEvent), or by GitHub when the branch below was deleted after its
// merge (AutomaticBaseChangeSucceededEvent, found live: GitHub's own move is only that one).
const QUERY_MOVED = `query($owner:String!,$name:String!,$pr:Int!){repository(owner:$owner,name:$name){pullRequest(number:$pr){baseRefName timelineItems(itemTypes:[BASE_REF_CHANGED_EVENT,AUTOMATIC_BASE_CHANGE_SUCCEEDED_EVENT],last:10){nodes{...on BaseRefChangedEvent{previousRefName currentRefName} ...on AutomaticBaseChangeSucceededEvent{oldBase newBase}}}}}}`

type Gh = (args: string[]) => Promise<GhAnswer<string>>

const unreadable = { ok: false as const, problem: 'failed' as const, message: 'gh’s answer couldn’t be read.' }

function graphql(gh: Gh, repo: string, query: string, pr: number): Promise<GhAnswer<string>> {
  const [owner, name] = repo.split('/')
  return gh(['api', 'graphql', '-f', `query=${query}`, '-F', `owner=${owner}`, '-F', `name=${name}`, '-F', `pr=${pr}`])
}

/** Whether `head` has `sha` in it, asked of GitHub: compared from `sha`, "ahead" or "identical". */
async function has(gh: Gh, repo: string, head: string, sha: string): Promise<GhAnswer<boolean>> {
  const answer = await gh(['api', `repos/${repo}/compare/${sha}...${head}`, '--jq', '.status'])
  if (!answer.ok) {
    // A commit GitHub no longer has (a force-push's old head, collected since) is one it hasn't.
    if (/\b404\b|no common ancestor|not found/i.test(answer.message)) return { ok: true, value: false }
    return answer
  }
  return { ok: true, value: ['ahead', 'identical'].includes(answer.value.trim()) }
}

/**
 * What `head` (the branch's commit on GitHub, going into `base`) should be rebased past, now that
 * pull request `below`, which it was built on, has merged.
 */
export async function restackFrom(
  gh: Gh,
  repo: string,
  below: number,
  head: string,
  base: string,
): Promise<GhAnswer<RestackFrom>> {
  const answer = await graphql(gh, repo, QUERY_HEADS, below)
  if (!answer.ok) return answer
  const pr = parsed<{
    data?: {
      repository?: {
        pullRequest?: {
          state: string
          baseRefName: string
          headRefOid: string
          mergeCommit: { oid: string } | null
          timelineItems: { nodes: ({ beforeCommit?: { oid: string }; afterCommit?: { oid: string } } | null)[] }
        } | null
      }
    }
  }>(answer.value)?.data?.repository?.pullRequest
  if (!pr) return unreadable
  if (pr.state !== 'MERGED') return { ok: true, value: { refused: `#${below} hasn’t merged.` } }
  if (pr.baseRefName !== base)
    return {
      ok: true,
      value: {
        refused: `#${below} merged into ${pr.baseRefName}, not ${base}, so leaving its commits out would leave ${pr.baseRefName}’s out too.`,
      },
    }
  if (!pr.mergeCommit) return unreadable
  const merged = await has(gh, repo, base, pr.mergeCommit.oid)
  if (!merged.ok) return merged
  if (!merged.value) return { ok: true, value: { refused: `#${below}’s merge isn’t in ${base} any more.` } }
  // Newest first: its last head, then each force-push's, latest first.
  const heads = [pr.headRefOid]
  for (const node of [...pr.timelineItems.nodes].reverse())
    heads.push(...[node?.afterCommit?.oid, node?.beforeCommit?.oid].filter((oid): oid is string => !!oid))
  for (const sha of new Set(heads)) {
    if (sha === head) continue
    const found = await has(gh, repo, head, sha)
    if (!found.ok) return found
    if (found.value) return { ok: true, value: { past: sha, below } }
  }
  return { ok: true, value: { none: true } }
}

/**
 * The pull request `pr` was built on, for the button: the branch GitHub last moved its base from
 * (to `base`, where it goes now), and that branch's pull request merged into `base`. Null when its
 * base was never moved, or the one it was on didn't merge there.
 */
export async function mergedBelow(gh: Gh, repo: string, pr: number, base: string): Promise<GhAnswer<number | null>> {
  const answer = await graphql(gh, repo, QUERY_MOVED, pr)
  if (!answer.ok) return answer
  const view = parsed<{
    data?: {
      repository?: {
        pullRequest?: {
          baseRefName: string
          timelineItems: {
            nodes: ({ previousRefName?: string; currentRefName?: string; oldBase?: string; newBase?: string } | null)[]
          }
        } | null
      }
    }
  }>(answer.value)?.data?.repository?.pullRequest
  if (!view) return unreadable
  const moves = view.timelineItems.nodes.map((node) => ({
    from: node?.previousRefName ?? node?.oldBase,
    to: node?.currentRefName ?? node?.newBase,
  }))
  const moved = moves.findLast((move) => move.to === base)
  if (!moved?.from || moved.from === base) return { ok: true, value: null }
  const list = await gh([
    'pr',
    'list',
    '-R',
    repo,
    '--head',
    moved.from,
    '--base',
    base,
    '--state',
    'merged',
    '--limit',
    '5',
    '--json',
    'number,isCrossRepository',
  ])
  if (!list.ok) return list
  const merged = (parsed<{ number: number; isCrossRepository: boolean }[]>(list.value || '[]') ?? []).find(
    (p) => !p.isCrossRepository,
  )
  return { ok: true, value: merged?.number ?? null }
}

/**
 * For the button and the pull request chip: whether `pr` (its commit on GitHub `head`, going into
 * `base`) needs a restack, and past what. Kept per commit: whether a branch still has the old
 * commits below doesn't change till it moves, so the chip asks GitHub once a push, not each look.
 */
export async function restackOf(
  gh: Gh,
  repo: string,
  pr: number,
  head: string,
  base: string,
): Promise<GhAnswer<RestackFrom>> {
  const key = `${repo}#${pr}@${head}>${base}`
  const kept = keptRestacks.get(key)
  if (kept) return { ok: true, value: kept }
  const below = await mergedBelow(gh, repo, pr, base)
  if (!below.ok) return below
  const from: GhAnswer<RestackFrom> =
    below.value === null ? { ok: true, value: { none: true } } : await restackFrom(gh, repo, below.value, head, base)
  if (from.ok) {
    keptRestacks.set(key, from.value)
    if (keptRestacks.size > 100) keptRestacks.delete(keptRestacks.keys().next().value!)
  }
  return from
}

const keptRestacks = new Map<string, RestackFrom>()
