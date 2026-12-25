// Runs one case through Claude Code itself (`claude -p`, on the signed-in subscription, no API
// key), turn by turn over stream-json, and turns the transcript into something graders can read.
import { spawn } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { createInterface } from 'node:readline'
import { clearTimeout, setTimeout } from 'node:timers'

const LIB = import.meta.dirname
const T3_PROMPT = readFileSync(join(LIB, 't3-system-prompt.md'), 'utf8')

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
  const env = { ...process.env }
  delete env.ANTHROPIC_API_KEY // the subscription, never a key
  delete env.CLAUDECODE
  Object.assign(env, {
    PATH: `${sb.bin}:${process.env.PATH}`,
    EVAL_T3_STATE: sb.statePath,
    EVAL_GH_LOG: sb.ghLog,
    POCKAGENT_DATA_DIR: sb.data,
  })
  const child = spawn('claude', args, { cwd: sb.repo, env, stdio: ['pipe', 'pipe', 'pipe'] })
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
  const exited = new Promise((resolve) => child.on('exit', resolve))
  const timer = setTimeout(() => child.kill('SIGTERM'), timeoutMs)
  let timedOut = false
  child.on('exit', (code, signal) => (timedOut = signal === 'SIGTERM'))

  for (let i = 0; i < turns.length; i++) {
    if (i > 0 && between) await between(i, sb)
    const text = typeof turns[i] === 'function' ? turns[i](sb) : turns[i]
    if (text == null) break // the case has nothing to say, e.g. no PR to wake about
    const done = new Promise((resolve) => (waiting = resolve))
    child.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: text } }) + '\n')
    const outcome = await Promise.race([done.then(() => 'result'), exited.then(() => 'exit')])
    if (outcome === 'exit') break
  }
  child.stdin.end()
  await exited
  clearTimeout(timer)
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
