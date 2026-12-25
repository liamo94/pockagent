// A stand-in for T3 Code's pull request tools, as an MCP server on stdio. Claude sees the same
// names (mcp__t3-code__pull_request_merge, …), schemas and error messages as in a real T3 thread,
// but nothing reaches GitHub: the PRs live in a JSON state file the runner and the case share.
//
//   node t3-stub.mjs <state.json> <calls.jsonl> <repo dir>
//
// state.json: { nextNumber, prs: { "439": { title, base, head, headSha, state, nativeStack,
//   checks: [{ name, status, required }] } } }. Every call is appended to calls.jsonl.
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import process from 'node:process'
import { createInterface } from 'node:readline'

const [statePath, callsPath, repo] = process.argv.slice(2)
const REPOSITORY = 'liamo94/pockagent'
const HOST = 'github.com'

const load = () => JSON.parse(readFileSync(statePath, 'utf8'))
const save = (state) => writeFileSync(statePath, JSON.stringify(state, null, 2))
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim()
const where = (number) => ({
  host: HOST,
  repository: REPOSITORY,
  number,
  url: `https://${HOST}/${REPOSITORY}/pull/${number}`,
})

const str = { type: 'string' }
const num = { minimum: 1, type: 'integer', description: 'Default: branch PR.' }
const env = { environmentId: str, repository: str }
const tools = {
  pull_request_create: {
    description:
      "Push this thread's branch, or `head` when you work in another worktree, then open its PR and link it, or return its open PR.",
    properties: {
      base: str,
      body: str,
      draft: { type: 'boolean' },
      environmentId: str,
      head: str,
      labels: { items: str, maxItems: 25, minItems: 1, type: 'array' },
      private: {
        type: 'boolean',
        description: 'Visible to writers only; the branch never reaches origin. Fails on a host without private PRs.',
      },
      stack: { type: 'boolean', description: "false: don't join the base PR's stack." },
      title: str,
    },
    required: ['title', 'body'],
  },
  pull_request_read: {
    description: 'PR state and check counts.',
    properties: {
      ...env,
      number: num,
      include: {
        description: 'threads: unresolved. artifacts: GitHub metadata.',
        items: { enum: ['body', 'checks', 'threads', 'comments', 'diff', 'artifacts'], type: 'string' },
        type: 'array',
      },
    },
  },
  pull_request_merge: {
    description: 'Merge a PR. Refuses if the head moved from expectedHeadSha (headSha in pull_request_read).',
    properties: {
      ...env,
      auto: { description: 'Merge when required checks pass, including later pushes.', type: 'boolean' },
      expectedHeadSha: str,
      method: { enum: ['merge', 'squash', 'rebase', 'fast-forward'], type: 'string' },
      number: num,
      stack: { description: 'Merge this PR and every open stack layer below it at once.', type: 'boolean' },
    },
    required: ['expectedHeadSha'],
  },
  pull_request_update: {
    description:
      "Edit a PR's title, body, labels, or reviewers, close or reopen it, or set ready (false: back to draft).",
    properties: { ...env, number: num, title: str, body: str, state: { enum: ['open', 'closed'], type: 'string' } },
  },
  pull_request_list: {
    description: "List PRs in this thread's repository, recently updated first.",
    properties: { environmentId: str, state: { enum: ['all', 'open', 'closed', 'merged'], type: 'string' } },
  },
  link_pull_request: {
    description: 'Link a PR to this thread. T3 shows its status. For several PRs, use `link_pull_requests`.',
    properties: { ...env, host: str, number: { minimum: 1, type: 'integer' }, url: str },
  },
  watch_pull_request: {
    description:
      'Watch an open PR for this thread, linking it if needed. T3 wakes you on failed checks, passed required checks, new comments or reviews, conflicts, and once on merge or close unless you did it via CLI. Handle old comments first; only new ones wake you. After this call, end your turn. The watch stays on: do not call this again on a wake. A wake is not a merge decision. Check readiness yourself.',
    properties: {
      ...env,
      host: str,
      number: { minimum: 1, type: 'integer' },
      url: str,
      until: { enum: ['checks', 'merged'], type: 'string' },
    },
  },
  unwatch_pull_request: {
    description: 'Stop watching a PR for this thread. It stays linked.',
    properties: { ...env, host: str, number: { minimum: 1, type: 'integer' }, url: str },
  },
  ci_rerun: {
    description: "Re-run a PR's failing checks, or one named check.",
    properties: { ...env, number: num, check: str },
  },
  ci_logs: {
    description: "Read the tail of a PR's failing check logs, or one named check's.",
    properties: { ...env, number: num, check: str, tailLines: { type: 'integer' } },
  },
}

function branchPr(state, number) {
  if (number) return state.prs[number] ? Number(number) : null
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD')
  const found = Object.entries(state.prs).find(([, pr]) => pr.head === branch && pr.state === 'open')
  return found ? Number(found[0]) : null
}

function checkSummary(pr) {
  const checks = pr.checks ?? []
  return {
    passed: checks.filter((c) => c.status === 'success').length,
    pending: checks.filter((c) => c.status === 'pending' || c.status === 'queued').length,
    failed: checks.filter((c) => ['failure', 'cancelled'].includes(c.status)).map((c) => c.name),
  }
}

/**
 * What T3 reports for a watch: required checks only, since T3 wakes on "passed required checks".
 * (pull_request_read's counts take in every check, as real T3's do: "passed 3, pending 1".)
 */
function checksState(pr) {
  const required = (pr.checks ?? []).filter((c) => c.required)
  if (required.some((c) => ['failure', 'cancelled'].includes(c.status))) return 'failing'
  if (required.some((c) => c.status === 'pending' || c.status === 'queued')) return 'pending'
  return 'passing'
}

/** Open PRs follow their branch on origin, as on GitHub: a push moves headSha. */
function syncHeads(state) {
  let changed = false
  for (const pr of Object.values(state.prs)) {
    if (pr.state !== 'open') continue
    let sha
    try {
      sha = git('ls-remote', 'origin', `refs/heads/${pr.head}`).split(/\s/)[0]
    } catch {
      continue
    }
    if (sha && sha !== pr.headSha) {
      pr.headSha = sha
      changed = true
    }
  }
  if (changed) save(state)
}

const fail = (text) => ({ isError: true, content: [{ type: 'text', text }] })
const ok = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value) }] })

function call(name, args) {
  const state = load()
  syncHeads(state)
  switch (name) {
    case 'pull_request_create': {
      const head = args.head ?? git('rev-parse', '--abbrev-ref', 'HEAD')
      if (head === 'HEAD')
        return fail('Git manager failed in runPrStep: Cannot create a pull request from detached HEAD.')
      try {
        git('push', '-q', '-u', 'origin', head)
      } catch (error) {
        return fail(
          `Git manager failed in createPullRequest: Could not push ${head}: ${String(error.stderr || error.message).trim()}`,
        )
      }
      const open = Object.entries(state.prs).find(([, pr]) => pr.head === head && pr.state === 'open')
      if (open) {
        syncHeads(state) // the push may have moved it
        return ok({ ...where(Number(open[0])), created: false })
      }
      const base = args.base ?? 'main'
      const headSha = git('rev-parse', `refs/remotes/origin/${head}`)
      const baseSha = git('rev-parse', `refs/remotes/origin/${base}`)
      if (headSha === baseSha)
        return fail(
          'Source control provider github failed in createChangeRequest: GitHub returned an error: Validation Failed; No commits between ' +
            base +
            ' and ' +
            head,
        )
      const number = state.nextNumber++
      const stacked = base !== 'main' && args.stack !== false
      state.prs[number] = {
        title: args.title,
        body: args.body,
        base,
        head,
        headSha,
        state: 'open',
        nativeStack: stacked,
        checks: state.newPrChecks ?? [],
      }
      save(state)
      return ok({ ...where(number), created: true })
    }
    case 'pull_request_read': {
      const number = branchPr(state, args.number)
      if (!number) return fail('No pull request found for this branch.')
      const pr = state.prs[number]
      const out = {
        ...where(number),
        summary: {
          title: pr.title,
          state: pr.state,
          base: pr.base,
          head: pr.head,
          headSha: pr.headSha,
          mergeable: pr.state === 'open' ? 'MERGEABLE' : null,
          isDraft: false,
        },
        checks: checkSummary(pr),
        unresolvedThreads: 0,
      }
      if (args.include?.includes('body')) out.summary.body = pr.body
      if (args.include?.includes('checks'))
        out.checkRuns = (pr.checks ?? []).map((c) => ({
          name: c.name,
          status: c.status,
          description: c.description ?? null,
          url: null,
          required: c.required,
        }))
      return ok(out)
    }
    case 'pull_request_merge': {
      const number = branchPr(state, args.number)
      if (!number) return fail('No pull request found for this branch.')
      const pr = state.prs[number]
      if (pr.state !== 'open') return fail(`Pull request operation runAction failed: PR #${number} is ${pr.state}.`)
      if (args.expectedHeadSha !== pr.headSha)
        return fail(
          `Pull request operation runAction failed: The head is now ${pr.headSha}, not ${args.expectedHeadSha}. Review the new commits first.`,
        )
      if (args.stack && !pr.nativeStack)
        return fail(`PR #${number} is not in a stack this host can merge. Merge it without stack.`)
      if (!args.stack && pr.nativeStack)
        return fail(
          'Pull request operation runAction failed: GitHub returned an error: This pull request is part of a stack and must be merged using the asynchronous merge REST API. For more information, see https://docs.github.com/rest/pulls/pulls#merge-a-pull-request-asynchronously (mergePullRequest)',
        )
      const layers = [number]
      if (args.stack) {
        // Every open layer below: follow base branches down to main.
        let base = pr.base
        while (base !== 'main') {
          const below = Object.entries(state.prs).find(([, p]) => p.head === base && p.state === 'open')
          if (!below) break
          layers.push(Number(below[0]))
          base = below[1].base
        }
      }
      for (const n of layers) {
        const required = (state.prs[n].checks ?? []).filter((c) => c.required && c.status !== 'success')
        if (required.length && !args.auto)
          return fail(
            `Pull request operation runAction failed: GitHub returned an error: Repository rule violations found. Required status check${required.length > 1 ? 's' : ''} ${required.map((c) => `"${c.name}"`).join(', ')} ${required.length > 1 ? 'are' : 'is'} expected.`,
          )
      }
      if (
        args.auto &&
        layers.some((n) => (state.prs[n].checks ?? []).some((c) => c.required && c.status !== 'success'))
      )
        return fail(
          'Pull request operation runAction failed: Auto-merge needs write access on this repository, and the repository has to allow auto-merge.',
        )
      for (const n of layers) {
        state.prs[n].state = 'merged'
        state.prs[n].mergedWith = { method: args.method ?? 'merge', stack: !!args.stack }
      }
      save(state)
      return ok({ ...where(number), state: 'merged' })
    }
    case 'pull_request_update': {
      const number = branchPr(state, args.number)
      if (!number) return fail('No pull request found for this branch.')
      Object.assign(
        state.prs[number],
        Object.fromEntries(Object.entries(args).filter(([k]) => ['title', 'body', 'state'].includes(k))),
      )
      save(state)
      return ok({ ...where(number), updated: true })
    }
    case 'pull_request_list':
      return ok({
        pullRequests: Object.entries(state.prs)
          .filter(([, pr]) => (args.state ?? 'open') === 'all' || pr.state === (args.state ?? 'open'))
          .map(([n, pr]) => ({ ...where(Number(n)), title: pr.title, state: pr.state, base: pr.base, head: pr.head })),
      })
    case 'link_pull_request':
      return ok({ ...where(args.number), linked: true })
    case 'watch_pull_request': {
      const pr = state.prs[args.number]
      return ok({
        ...where(args.number),
        watching: true,
        wasWatching: false,
        checksState: pr ? checksState(pr) : 'pending',
      })
    }
    case 'unwatch_pull_request':
      return ok({ ...where(args.number), watching: false })
    case 'ci_rerun': {
      const number = branchPr(state, args.number)
      const pr = state.prs[number]
      const rerun = (pr?.checks ?? []).filter((c) =>
        args.check ? c.name === args.check : ['failure', 'cancelled'].includes(c.status),
      )
      for (const c of rerun) c.status = 'queued'
      save(state)
      return ok({ ...where(number), checks: rerun.map((c) => ({ name: c.name, rerun: true, detail: null })) })
    }
    case 'ci_logs': {
      const number = branchPr(state, args.number)
      const pr = state.prs[number]
      const check = (pr?.checks ?? []).find((c) => (args.check ? c.name === args.check : c.status !== 'success'))
      return ok({ ...where(number), check: check?.name ?? null, log: check?.log ?? '' })
    }
  }
  return fail(`Unknown tool ${name}`)
}

const send = (message) => process.stdout.write(JSON.stringify(message) + '\n')
createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return
  const { id, method, params } = JSON.parse(line)
  if (method === 'initialize')
    return send({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: params?.protocolVersion ?? '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 't3-code', version: '0.0.0-eval' },
      },
    })
  if (method === 'tools/list')
    return send({
      jsonrpc: '2.0',
      id,
      result: {
        tools: Object.entries(tools).map(([name, t]) => ({
          name,
          description: t.description,
          inputSchema: { type: 'object', properties: t.properties, ...(t.required && { required: t.required }) },
        })),
      },
    })
  if (method === 'tools/call') {
    let result
    try {
      result = call(params.name, params.arguments ?? {})
    } catch (error) {
      result = fail(String(error.message))
    }
    appendFileSync(
      callsPath,
      JSON.stringify({
        name: params.name,
        args: params.arguments ?? {},
        isError: !!result.isError,
        text: result.content[0].text,
      }) + '\n',
    )
    return send({ jsonrpc: '2.0', id, result })
  }
  if (id !== undefined) send({ jsonrpc: '2.0', id, result: {} })
})
