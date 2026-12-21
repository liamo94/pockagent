// Locks the GitHub repo down once it's public (13.16). GitHub only allows these on a public repo
// (or a paid plan), so run it right after changing the repo's visibility:
//
//   pnpm repo:protect             applies everything below, then prints what's on
//   pnpm repo:protect --dry-run   prints what it would send, changes nothing
//
// It's safe to run again: each ruleset is found by its name and replaced.
//
// - "main: no force-push or delete": nobody, you included, can rewrite or delete main.
// - "main: through a pull request": changes reach main by pull request with Checks (Linux),
//   Tests (macOS) and Changelog green.
//   You (an admin) can bypass it, so pushing to main yourself still works.
// - "release tags": only you can make, move or delete a v* tag, which starts a signed release.
// - Actions waits for your approval before running a pull request from anyone outside the repo.
// - Secret scanning, with push protection: GitHub refuses a push that contains a key it recognises.
// - Private vulnerability reporting (13.7): SECURITY.md sends reports to the Security tab's
//   "Report a vulnerability", which only the maintainers see.
import { execFileSync } from 'node:child_process'
import console from 'node:console'
import process from 'node:process'

const dryRun = process.argv.includes('--dry-run')

// GitHub's id for the repository admin role, in a ruleset's bypass list.
const ADMIN_ROLE = 5
const adminBypass = [{ actor_id: ADMIN_ROLE, actor_type: 'RepositoryRole', bypass_mode: 'always' }]

const RULESETS = [
  {
    name: 'main: no force-push or delete',
    target: 'branch',
    enforcement: 'active',
    conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } },
    bypass_actors: [],
    rules: [{ type: 'deletion' }, { type: 'non_fast_forward' }],
  },
  {
    name: 'main: through a pull request',
    target: 'branch',
    enforcement: 'active',
    conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } },
    bypass_actors: adminBypass,
    rules: [
      {
        type: 'pull_request',
        parameters: {
          required_approving_review_count: 0,
          dismiss_stale_reviews_on_push: false,
          require_code_owner_review: false,
          require_last_push_approval: false,
          required_review_thread_resolution: false,
        },
      },
      {
        type: 'required_status_checks',
        parameters: {
          strict_required_status_checks_policy: false,
          // The jobs' names in .github/workflows/ci.yml and changelog.yml. A job skipped by its `if`
          // counts as passed, which is how Tests (macOS) passes on a pull request of only docs.
          required_status_checks: [
            { context: 'Checks (Linux)' },
            { context: 'Tests (macOS)' },
            { context: 'Changelog' },
          ],
        },
      },
    ],
  },
  {
    name: 'release tags',
    target: 'tag',
    enforcement: 'active',
    conditions: { ref_name: { include: ['refs/tags/v*'], exclude: [] } },
    bypass_actors: adminBypass,
    rules: [{ type: 'creation' }, { type: 'update' }, { type: 'deletion' }],
  },
]

function gh(args, input) {
  return execFileSync('gh', args, { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'inherit'] })
}

function api(method, path, body) {
  if (dryRun && method !== 'GET') {
    console.log(`${method} ${path}${body ? `\n${JSON.stringify(body, null, 2)}` : ''}\n`)
    return null
  }
  const args = ['api', '-X', method, path]
  if (body) args.push('--input', '-')
  const out = gh(args, body ? JSON.stringify(body) : undefined)
  return out.trim() ? JSON.parse(out) : null
}

const { nameWithOwner: repo, visibility } = JSON.parse(gh(['repo', 'view', '--json', 'nameWithOwner,visibility']))
if (visibility !== 'PUBLIC' && !dryRun) {
  console.error(`${repo} is ${visibility.toLowerCase()}. Make it public first: GitHub allows these only then.`)
  process.exit(1)
}

const existing = visibility === 'PUBLIC' ? api('GET', `repos/${repo}/rulesets`) : []
for (const ruleset of RULESETS) {
  const found = existing.find((r) => r.name === ruleset.name)
  if (found) api('PUT', `repos/${repo}/rulesets/${found.id}`, ruleset)
  else api('POST', `repos/${repo}/rulesets`, ruleset)
}

api('PUT', `repos/${repo}/actions/permissions/fork-pr-contributor-approval`, {
  approval_policy: 'all_external_contributors',
})

api('PATCH', `repos/${repo}`, {
  security_and_analysis: {
    secret_scanning: { status: 'enabled' },
    secret_scanning_push_protection: { status: 'enabled' },
  },
})

api('PUT', `repos/${repo}/private-vulnerability-reporting`)

if (dryRun) process.exit(0)

const rulesets = api('GET', `repos/${repo}/rulesets`)
const approval = api('GET', `repos/${repo}/actions/permissions/fork-pr-contributor-approval`)
const { security_and_analysis: security } = api('GET', `repos/${repo}`)
console.log(`${repo}:`)
for (const r of rulesets) console.log(`  ruleset "${r.name}": ${r.enforcement}`)
console.log(`  outside pull requests' Actions wait for: ${approval.approval_policy}`)
console.log(`  secret scanning: ${security.secret_scanning?.status}`)
console.log(`  push protection: ${security.secret_scanning_push_protection?.status}`)
const reporting = api('GET', `repos/${repo}/private-vulnerability-reporting`)
console.log(`  private vulnerability reporting: ${reporting.enabled ? 'enabled' : 'disabled'}`)
