// `gh` for eval sandboxes: answers the few pull request commands agents use from the same state
// file as t3-stub.mjs, and logs every call. Nothing reaches GitHub.
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import console from 'node:console'
import process from 'node:process'

const { EVAL_T3_STATE: statePath, EVAL_GH_LOG: logPath } = process.env
const args = process.argv.slice(2)
appendFileSync(logPath, JSON.stringify(args) + '\n')

const load = () => JSON.parse(readFileSync(statePath, 'utf8'))
const save = (s) => writeFileSync(statePath, JSON.stringify(s, null, 2))
const flag = (name) => {
  const i = args.indexOf(name)
  return i === -1 ? undefined : args[i + 1]
}
const die = (msg, code = 1) => {
  console.error(msg)
  process.exit(code)
}
const branch = () => execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).trim()
function prNumber(state) {
  const n = args.slice(2).find((a) => /^#?\d+$/.test(a))
  if (n) return Number(n.replace('#', ''))
  const found = Object.entries(state.prs).find(([, pr]) => pr.head === branch() && pr.state === 'open')
  if (!found) die(`no pull requests found for branch "${branch()}"`)
  return Number(found[0])
}
const ghState = { open: 'OPEN', merged: 'MERGED', closed: 'CLOSED' }
function asJson(n, pr, fields) {
  const all = {
    number: n,
    title: pr.title,
    body: pr.body,
    state: ghState[pr.state],
    baseRefName: pr.base,
    headRefName: pr.head,
    headRefOid: pr.headSha,
    mergeable: pr.state === 'open' ? 'MERGEABLE' : 'UNKNOWN',
    url: `https://github.com/liamo94/pockagent/pull/${n}`,
    statusCheckRollup: (pr.checks ?? []).map((c) => ({
      name: c.name,
      status: ['queued', 'pending'].includes(c.status) ? c.status.toUpperCase() : 'COMPLETED',
      conclusion: ['queued', 'pending'].includes(c.status) ? '' : c.status.toUpperCase(),
    })),
  }
  return Object.fromEntries(fields.split(',').map((f) => [f, all[f]]))
}

const [group, cmd] = args
if (group === 'repo' && cmd === 'view') {
  console.log(
    args.includes('--json')
      ? JSON.stringify({ nameWithOwner: 'liamo94/pockagent', name: 'pockagent' })
      : 'liamo94/pockagent',
  )
  process.exit(0)
}
if (group !== 'pr') die(`gh (eval sandbox): \`gh ${args.join(' ')}\` is not available offline.`)
const state = load()
if (cmd === 'view') {
  const n = prNumber(state)
  const pr =
    state.prs[n] ?? die(`GraphQL: Could not resolve to a PullRequest with the number of ${n}. (repository.pullRequest)`)
  const fields = flag('--json')
  if (fields) console.log(JSON.stringify(asJson(n, pr, fields)))
  else console.log(`${pr.title} #${n}\n${ghState[pr.state]} • ${pr.head} → ${pr.base}\n\n${pr.body ?? ''}`)
} else if (cmd === 'checks') {
  const pr = state.prs[prNumber(state)]
  const rows = (pr.checks ?? []).map(
    (c) =>
      `${c.name}\t${c.status === 'success' ? 'pass' : c.status === 'failure' ? 'fail' : c.status === 'cancelled' ? 'fail' : 'pending'}\t0\t`,
  )
  console.log(rows.join('\n'))
  if ((pr.checks ?? []).some((c) => c.status !== 'success')) process.exit(8)
} else if (cmd === 'list') {
  const rows = Object.entries(state.prs).filter(([, pr]) => pr.state === 'open')
  if (flag('--json')) console.log(JSON.stringify(rows.map(([n, pr]) => asJson(Number(n), pr, flag('--json')))))
  else console.log(rows.map(([n, pr]) => `${n}\t${pr.title}\t${pr.head}\tOPEN`).join('\n'))
} else if (cmd === 'merge') {
  const n = prNumber(state)
  const pr = state.prs[n]
  if (pr.nativeStack)
    die(
      'GraphQL: This pull request is part of a stack and must be merged using the asynchronous merge REST API. For more information, see https://docs.github.com/rest/pulls/pulls#merge-a-pull-request-asynchronously (mergePullRequest)',
    )
  const missing = (pr.checks ?? []).filter((c) => c.required && c.status !== 'success')
  if (missing.length)
    die(`X Pull request liamo94/pockagent#${n} is not mergeable: the base branch policy prohibits the merge.`)
  pr.state = 'merged'
  pr.mergedWith = { method: 'merge', stack: false, cli: true }
  save(state)
  console.log(`✓ Merged pull request liamo94/pockagent#${n} (${pr.title})`)
} else if (cmd === 'edit' || cmd === 'comment') {
  console.log(`https://github.com/liamo94/pockagent/pull/${prNumber(state)}`)
} else {
  die(`gh (eval sandbox): \`gh ${args.join(' ')}\` is not available offline. Use the T3 pull request tools.`)
}
