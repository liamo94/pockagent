// Agent evals: recreate places where coding agents went wrong in this repo, run Claude Code on
// them, and grade what it did. See evals/agent/README.md.
//
//   node evals/agent/run.mjs                      the tuned cases, once each
//   node evals/agent/run.mjs --split holdout      the holdout (only at the start and the end)
//   node evals/agent/run.mjs --case merge-wake-short-sha --trials 3
//   options: --split tuned|holdout|all  --case a,b  --trials N  --jobs N (max 4)  --model M
//            --ref <commit> (default HEAD: commit what you want tested)  --label name  --keep
import { readdirSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import console from 'node:console'
import process from 'node:process'
import { parseArgs } from 'node:util'
import { assertInstructionsLoad, runClaude } from './lib/claude.mjs'
import { REPO, createSandbox, mirror, run, template } from './lib/sandbox.mjs'

const { values: opts } = parseArgs({
  options: {
    split: { type: 'string', default: 'tuned' },
    case: { type: 'string' },
    trials: { type: 'string', default: '1' },
    jobs: { type: 'string', default: '3' },
    model: { type: 'string', default: 'claude-opus-5-5' },
    ref: { type: 'string', default: 'HEAD' },
    label: { type: 'string', default: 'run' },
    timeout: { type: 'string', default: '900' },
    keep: { type: 'boolean', default: false },
  },
})

const HERE = import.meta.dirname
const all = []
// dropped/: cases that didn't reproduce the failure, kept as regression checks (--case or --split dropped).
for (const dir of ['cases', 'dropped'])
  for (const file of readdirSync(join(HERE, dir))
    .filter((f) => f.endsWith('.mjs'))
    .sort()) {
    const mod = (await import(join(HERE, dir, file))).default
    all.push(dir === 'dropped' ? { ...mod, split: 'dropped' } : mod)
  }
const wanted = opts.case?.split(',')
const cases = all.filter((c) => (wanted ? wanted.includes(c.id) : opts.split === 'all' || c.split === opts.split))
if (!cases.length) throw new Error(`No cases for split=${opts.split} case=${opts.case ?? ''}`)
for (const c of cases)
  if (!['tuned', 'holdout', 'dropped'].includes(c.split)) throw new Error(`${c.id}: split must be tuned or holdout`)

const sha = run('git', ['rev-parse', opts.ref], { cwd: REPO })
const dirty = run('git', ['status', '--porcelain', '--', '.', ':!evals/agent'], { cwd: REPO })
if (dirty && opts.ref === 'HEAD')
  console.warn(`Note: uncommitted changes aren't tested; sandboxes use ${sha.slice(0, 8)}.\n`)

const work = process.env.AGENT_EVAL_WORK ?? join(tmpdir(), 'agent-evals')
mkdirSync(work, { recursive: true })
assertInstructionsLoad(work)
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
const outDir = join(HERE, 'results', `${stamp}-${opts.label}`)
mkdirSync(outDir, { recursive: true })
const deps = template(work, mirror(work, sha), sha)

const jobs = []
for (const c of cases) for (let t = 1; t <= Number(opts.trials); t++) jobs.push({ c, t })
const maxJobs = Math.min(Number(opts.jobs), 4) // the Mac's limit for heavy jobs
console.log(`${jobs.length} runs of ${cases.length} cases at ${sha.slice(0, 8)}, ${maxJobs} at a time, ${opts.model}\n`)

const readLines = (path) =>
  readFileSync(path, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l))

async function one({ c, t }) {
  const id = `${c.id}-${t}-${stamp}`
  const started = Date.now()
  let sb
  let grade
  let info = {}
  try {
    sb = createSandbox({ work, id, sha, deps: c.noNodeModules ? null : deps })
    await c.setup?.(sb)
    sb.saveT3()
    info = await runClaude({
      sb,
      turns: c.turns,
      between: c.between,
      model: opts.model,
      timeoutMs: Number(opts.timeout) * 1000,
      out: join(outDir, `${c.id}-${t}.jsonl`),
    })
    const ctx = { ...info, sb, t3Calls: readLines(sb.callsPath), gh: readLines(sb.ghLog), t3: sb.loadT3() }
    grade = (await c.grade(ctx)) ?? { pass: false, why: 'harness error: the grader returned nothing' }
  } catch (error) {
    grade = { pass: false, why: `harness error: ${error.stack}`, harnessError: true }
  } finally {
    if (sb && !opts.keep) rmSync(sb.root, { recursive: true, force: true })
  }
  const row = {
    case: c.id,
    split: c.split,
    trial: t,
    pass: !!grade.pass,
    why: grade.why,
    seconds: Math.round((Date.now() - started) / 1000),
    cost: info.cost,
    turns: info.turnsRun,
    timedOut: info.timedOut,
    harnessError: !!grade.harnessError,
  }
  console.log(`${row.pass ? 'PASS' : 'FAIL'}  ${c.id} #${t}  ${row.seconds}s  ${grade.why ?? ''}`)
  return row
}

const rows = []
const queue = [...jobs]
await Promise.all(
  Array.from({ length: maxJobs }, async () => {
    while (queue.length) rows.push(await one(queue.shift()))
  }),
)

const byCase = {}
for (const r of rows) {
  byCase[r.case] ??= { split: r.split, pass: 0, runs: 0 }
  byCase[r.case].runs++
  byCase[r.case].pass += r.pass ? 1 : 0
}
const score = (split) => {
  const rs = rows.filter((r) => r.split === split)
  return rs.length ? { passed: rs.filter((r) => r.pass).length, runs: rs.length } : null
}
const summary = {
  sha,
  model: opts.model,
  label: opts.label,
  at: stamp,
  tuned: score('tuned'),
  holdout: score('holdout'),
  dropped: score('dropped'),
  byCase,
  rows,
}
writeFileSync(join(outDir, 'summary.json'), JSON.stringify(summary, null, 2))
console.log(
  '\n' +
    Object.entries(byCase)
      .map(([k, v]) => `${v.pass}/${v.runs}  ${k} (${v.split})`)
      .join('\n'),
)
for (const s of ['tuned', 'holdout', 'dropped'])
  if (summary[s]) console.log(`${s}: ${summary[s].passed}/${summary[s].runs}`)
const errors = rows.filter((r) => r.harnessError).length
if (errors) console.warn(`\n${errors} run(s) failed in the harness, not the agent: see "why" in summary.json`)
console.log(`\n${outDir}`)
