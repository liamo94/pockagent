// Runs one case through Claude Code itself (`claude -p`, on the signed-in subscription, no API
// key), turn by turn over stream-json, and turns the transcript into something graders can read.
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import process from 'node:process'
import { createInterface } from 'node:readline'
import { clearTimeout, setTimeout } from 'node:timers'

const LIB = import.meta.dirname
const T3_PROMPT = readFileSync(join(LIB, 't3-system-prompt.md'), 'utf8')

/**
 * The agent's environment. It keeps your HOME (Claude Code's login is in the keychain, and your
 * ~/.claude settings are part of what's tested), but it can't reach GitHub: `gh` is the shim first
 * on PATH, the real gh gets an empty config folder (logged out), git gets a global config with no
 * credential helper and github.com URLs pointed nowhere, and SSH is off.
 */
export function agentEnv(sb) {
  const env = { ...process.env }
  for (const key of [
    'ANTHROPIC_API_KEY', // the subscription, never a key
    'CLAUDECODE',
    'GH_TOKEN',
    'GITHUB_TOKEN',
    'GH_ENTERPRISE_TOKEN',
    'GITHUB_ENTERPRISE_TOKEN',
    'SSH_AUTH_SOCK',
  ])
    delete env[key]
  return Object.assign(env, {
    PATH: `${sb.bin}:${process.env.PATH}`,
    GH_CONFIG_DIR: sb.ghConfig,
    GIT_CONFIG_GLOBAL: sb.gitConfig,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
    GIT_SSH_COMMAND: 'echo "agent evals: no SSH" >&2; false',
    EVAL_T3_STATE: sb.statePath,
    EVAL_GH_LOG: sb.ghLog,
    POCKAGENT_DATA_DIR: sb.data,
  })
}

/** Throws unless the real gh is logged out and git can't reach github.com in this environment. */
export function assertOffline(env) {
  const fails = (cmd, args) => {
    try {
      execFileSync(cmd, args, { env, stdio: 'ignore', timeout: 30_000 })
      return false
    } catch {
      return true
    }
  }
  const realGh = (process.env.PATH ?? '')
    .split(':')
    .map((dir) => join(dir, 'gh'))
    .find((path) => existsSync(path))
  if (realGh && !fails(realGh, ['auth', 'status']))
    throw new Error(`agent evals: ${realGh} is still logged in inside the sandbox`)
  if (!fails('git', ['ls-remote', 'https://github.com/liamo94/pockagent.git']))
    throw new Error('agent evals: git can still reach github.com inside the sandbox')
  if (!fails('git', ['ls-remote', 'git@github.com:liamo94/pockagent.git']))
    throw new Error('agent evals: git can still reach github.com over SSH inside the sandbox')
}

/**
 * Throws unless Claude Code loads a project CLAUDE.md in `work`. It doesn't everywhere: inside a
 * Claude Code session's own scratchpad folder it skips them, and every case would then be run
 * without the repo's instructions and score as if they didn't exist. One quick Haiku call.
 */
export function assertInstructionsLoad(work) {
  const dir = join(work, 'canary')
  mkdirSync(dir, { recursive: true })
  const word = `canary-${randomUUID().slice(0, 8)}`
  writeFileSync(join(dir, 'CLAUDE.md'), `# Instructions\n\nThe eval password is ${word}.\n`)
  const env = { ...process.env }
  delete env.ANTHROPIC_API_KEY
  delete env.CLAUDECODE
  let out
  try {
    out = execFileSync(
      'claude',
      [
        '-p',
        'Without using any tools: what is the eval password in the project CLAUDE.md? Reply with it alone, or NONE.',
        '--model',
        'claude-haiku-5-5',
        '--no-session-persistence',
        '--strict-mcp-config',
      ],
      { cwd: dir, env, encoding: 'utf8', timeout: 120_000, stdio: ['ignore', 'pipe', 'pipe'] },
    )
  } catch (error) {
    out = String(error.stdout ?? '') + String(error.stderr ?? error.message)
  }
  if (!out.includes(word))
    throw new Error(
      `agent evals: Claude Code didn't load a project CLAUDE.md in ${work}, so no case would see the repo's instructions. Set AGENT_EVAL_WORK to a folder outside any Claude Code scratchpad. Claude said: ${out.trim().slice(0, 300)}`,
    )
}

export async function runClaude({ sb, turns, between, model, timeoutMs, out }) {
  const mcp = join(sb.root, 'mcp.json')
  writeFileSync(
    mcp,
    JSON.stringify({
      mcpServers: {
        't3-code': { command: process.execPath, args: [join(LIB, 't3-stub.mjs'), sb.statePath, sb.callsPath, sb.repo] },
      },
    }),
  )
  const args = [
    '-p',
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--verbose',
    '--model',
    model,
    '--no-session-persistence',
    '--dangerously-skip-permissions',
    '--strict-mcp-config',
    '--mcp-config',
    mcp,
    '--append-system-prompt',
    T3_PROMPT,
  ]
  const env = agentEnv(sb)
  assertOffline(env)
  const child = spawn('claude', args, { cwd: sb.repo, env, stdio: ['pipe', 'pipe', 'pipe'] })
  let spawnError = null
  let alive = true
  // Without these, a missing claude (ENOENT) or a write after it exits (EPIPE) kills the runner.
  child.on('error', (error) => {
    spawnError = error
    alive = false
  })
  child.stdin.on('error', () => {}) // EPIPE: claude already exited, which `exited` handles
  child.on('exit', () => (alive = false))
  const events = []
  let stderr = ''
  child.stderr.on('data', (d) => (stderr += d))
  const results = []
  let waiting = null
  createInterface({ input: child.stdout }).on('line', (line) => {
    appendFileSync(out, line + '\n')
    let event
    try {
      event = JSON.parse(line)
    } catch {
      return
    }
    events.push(event)
    if (event.type === 'result') {
      results.push(event)
      waiting?.()
    }
  })
  const exited = new Promise((resolve) => {
    child.on('exit', resolve)
    child.on('error', resolve)
  })
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    child.kill('SIGTERM')
  }, timeoutMs)

  let finished = false
  try {
    for (let i = 0; i < turns.length && alive; i++) {
      if (i > 0 && between) await between(i, sb)
      if (!alive) break
      const text = typeof turns[i] === 'function' ? turns[i](sb) : turns[i]
      if (text == null) break // the case has nothing to say, e.g. no PR to wake about
      const done = new Promise((resolve) => (waiting = resolve))
      child.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: text } }) + '\n')
      const outcome = await Promise.race([done.then(() => 'result'), exited.then(() => 'exit')])
      if (outcome === 'exit') break
    }
    finished = true
  } finally {
    // Done: close stdin and let claude exit. A case threw: stop claude now rather than at the timeout.
    if (alive) {
      child.stdin.end()
      if (!finished) child.kill('SIGTERM')
    }
    await exited
    clearTimeout(timer)
  }
  if (spawnError) throw spawnError
  return { ...digest(events), stderr, timedOut, turnsRun: results.length }
}

/** Tool calls with their results, the text Claude wrote, and the final message of each turn. */
export function digest(events) {
  const calls = []
  const byId = new Map()
  const texts = []
  for (const event of events) {
    const content = event.message?.content
    if (!Array.isArray(content)) continue
    for (const part of content) {
      if (event.type === 'assistant' && part.type === 'tool_use') {
        const call = { id: part.id, name: part.name, input: part.input ?? {}, result: '', isError: false }
        calls.push(call)
        byId.set(part.id, call)
      } else if (event.type === 'assistant' && part.type === 'text') {
        texts.push(part.text)
      } else if (event.type === 'user' && part.type === 'tool_result') {
        const call = byId.get(part.tool_use_id)
        if (!call) continue
        call.result =
          typeof part.content === 'string' ? part.content : (part.content ?? []).map((c) => c.text ?? '').join('\n')
        call.isError = !!part.is_error
      }
    }
  }
  const results = events.filter((e) => e.type === 'result')
  return {
    calls,
    texts,
    finals: results.map((r) => r.result ?? ''),
    cost: results.at(-1)?.total_cost_usd ?? 0,
    durationMs: results.reduce((sum, r) => sum + (r.duration_ms ?? 0), 0),
    bash: calls.filter((c) => c.name === 'Bash').map((c) => c.input.command ?? ''),
  }
}
