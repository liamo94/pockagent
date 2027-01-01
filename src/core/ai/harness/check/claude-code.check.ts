import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { streamText } from 'ai'
import { z } from 'zod'
import { SignedOut } from '../../models/definition'
import type { ClaudeCodeModel } from '../claude-code/model'
import { claudeCodeModel, findClaude, listCommands, listModels, OUTLIVES_REPLY, readAccount } from '../claude-code/cli'
import { anthropicText, anthropicToolCall, isMessages } from './anthropic'
import { fakeServer, type FakeServer, type NoNetwork, type Reply, type Sent } from './fake-servers'
import { hostsOf, isolate, scratch, steering, workIn, working } from './setup'

/**
 * The harness check for Claude Code (12.6): the `claude` you have installed, driven by pockagent's
 * own code (claude-code/cli.ts) through the Agent SDK, against a fake Anthropic API. It checks what
 * pockagent relies on: the sign-in status it reads, the model list, the stream it shows, what it
 * sends, and the permission question in a folder. Run with `pnpm harness:check`, before upgrading
 * Claude Code or the SDK. See docs/harness-check.md.
 */

/** Where it may go on its own, as checked: its model list. A new one fails, to look at. */
const KNOWN_HOSTS = ['api.anthropic.com']

/** The `claude` you have installed, or another to try before upgrading (`HARNESS_CLAUDE`). */
const path = process.env.HARNESS_CLAUDE || (await findClaude())
let net: NoNetwork
/** Its own config folder, so none of your settings or your login come into it. */
const folder = scratch('claude-config')
let server: FakeServer | undefined
const body = (sent: Sent) => sent.body as Record<string, unknown> & { messages: { content: unknown }[] }

/** A fake API answering with `replies`, for one test. */
async function serve(replies: Parameters<typeof fakeServer>[1]): Promise<FakeServer> {
  await server?.close()
  server = await fakeServer(isMessages, replies)
  process.env.ANTHROPIC_BASE_URL = server.url
  return server
}

/** The path request_secret's result gave the model, from what was sent to the API. */
function givenPath(sent: Sent): string {
  const file = /Name (\S+) in the command that needs it/.exec(JSON.stringify(body(sent).messages))?.[1]
  if (!file) throw new Error('The model wasn’t given a path.')
  return file
}

describe.skipIf(!path)('Claude Code', () => {
  beforeAll(async () => {
    net = await isolate()
    // A login it accepts without asking Anthropic, so its requests reach the fake API.
    process.env.CLAUDE_CODE_OAUTH_TOKEN = 'check'
  })
  afterAll(async () => {
    await server?.close()
    await net?.close()
  })

  it('says its version', () => {
    const version = execFileSync(path!, ['--version'], { encoding: 'utf8' }).trim()
    console.log(`Claude Code ${version}, at ${path}`)
    expect(version).toMatch(/^\d+\.\d+\.\d+/)
  })

  it('says it isn’t signed in, as JSON (readAccount)', async () => {
    delete process.env.CLAUDE_CODE_OAUTH_TOKEN
    try {
      await expect(readAccount(path!, folder)).rejects.toThrow(SignedOut)
    } finally {
      process.env.CLAUDE_CODE_OAUTH_TOKEN = 'check'
    }
  })

  it('lists its models, with names and thinking levels (listModels)', async () => {
    const models = await listModels({ path: path!, folder })
    console.log(`Models: ${models.map((m) => `${m.modelId} (${m.resolvesTo ?? '?'})`).join(', ')}`)
    expect(models.length).toBeGreaterThan(0)
    for (const model of models) {
      expect(model.name, model.modelId).toBeTruthy()
      expect(model.resolvesTo, `${model.modelId} doesn’t say which model it is`).toMatch(/^claude-/)
    }
    expect(models.some((m) => m.capabilities?.reasoningLevels?.length)).toBe(true)
  })

  it('streams a chat’s reply: its thinking, then the text, then the usage', async () => {
    const api = await serve([anthropicText('Hello from the check.', 'Thinking it over.')])
    // The fake API answers at once, so the first words' wait is Claude Code's own start (12.15).
    const started = performance.now()
    let firstWords: number | undefined
    const result = streamText({
      model: claudeCodeModel({ path: path!, folder, account: 'check' }, 'sonnet'),
      system: 'You are the harness check.',
      prompt: 'Say hello.',
      reasoning: 'high',
      onChunk: ({ chunk }) => {
        if (chunk.type === 'text-delta' || chunk.type === 'reasoning-delta') firstWords ??= performance.now() - started
      },
    })
    expect(await result.reasoningText).toBe('Thinking it over.')
    console.log(
      `Claude Code's first words came ${Math.round(firstWords!)} ms after asking, from an API that answers at once`,
    )
    expect(await result.text).toBe('Hello from the check.')
    const usage = await result.usage
    expect(usage.inputTokens).toBe(20)
    expect(usage.outputTokens).toBe(7)

    const sent = api.sent.filter(isMessages)
    expect(sent).toHaveLength(1)
    const request = body(sent[0]!)
    const tools = (request.tools as { name: string }[] | undefined) ?? []
    console.log(
      `A chat sends: model ${String(request.model)}, ${tools.length} tools, keys ${Object.keys(request).join(', ')}`,
    )
    // Plain chat: its tools off, our system prompt, the effort asked for, and the summary of its thinking.
    expect(tools.map((t) => t.name)).toEqual([])
    expect(JSON.stringify(request.system)).toContain('You are the harness check.')
    expect(JSON.stringify(request)).toContain('"effort":"high"')
    expect(request.thinking).toMatchObject({ type: 'adaptive' })
    expect(JSON.stringify(request.messages)).toContain('Say hello.')
  })

  it('takes our tools through an MCP server inside pockagent, sent up front, asking only as they say', async () => {
    const api = await serve([
      anthropicToolCall('toolu_find', 'mcp__pockagent__find_chats', { query: 'lisbon' }),
      anthropicToolCall('toolu_start', 'mcp__pockagent__start_chat', { message: 'Plan day two.' }),
      anthropicText('Done.'),
    ])
    const ran: unknown[] = []
    const ours = (name: string, needs: { asksAfterOutside?: boolean }) => ({
      name,
      description: `The check's ${name}.`,
      inputSchema: z.object({ query: z.string().optional(), message: z.string().optional() }),
      needsApproval: false,
      ...needs,
      execute: async (input: unknown) => {
        ran.push({ [name]: input })
        return name === 'find_chats'
          ? [{ id: 'c1', title: 'Lisbon' }]
          : { action: 'started', chatId: 'c2', title: 'Day two' }
      },
    })
    const asked: { toolName: string; allowed?: string }[] = []
    const web = {
      search: false,
      fetch: false,
      tools: [ours('find_chats', {}), ours('start_chat', { asksAfterOutside: true })],
      approve: async (call: { toolName: string; allowed?: string }) => {
        asked.push({ toolName: call.toolName, ...(call.allowed && { allowed: call.allowed }) })
        return { allow: true as const }
      },
    }
    const result = streamText({
      model: (claudeCodeModel({ path: path!, folder, account: 'check' }, 'sonnet') as ClaudeCodeModel).withWeb(web),
      system: 'You are the harness check.',
      prompt: 'Find my Lisbon chat and carry it on.',
    })
    const parts = []
    for await (const part of result.fullStream) parts.push(part)
    expect(await result.text).toBe('Done.')
    // Both ran in this process; find_chats went without asking, start_chat asked the approver,
    // which lets it go unless the reply read outside text ('no-ask').
    expect(ran).toEqual([{ find_chats: { query: 'lisbon' } }, { start_chat: { message: 'Plan day two.' } }])
    expect(asked).toEqual([{ toolName: 'start_chat', allowed: 'no-ask' }])
    // Shown by their own names, with what they returned.
    const calls = parts.filter((p) => p.type === 'tool-call').map((p) => p.toolName)
    expect(calls).toEqual(['find_chats', 'start_chat'])
    expect(JSON.stringify(parts.find((p) => p.type === 'tool-result'))).toContain('Lisbon')
    // Sent with the first request, not left for a tool search plain chat doesn't have.
    const first = body(api.sent.filter(isMessages)[0]!)
    const names = ((first.tools as { name: string }[] | undefined) ?? []).map((t) => t.name)
    console.log(`Plain chat with our tools sends: ${names.join(', ')}`)
    expect(names).toEqual(expect.arrayContaining(['mcp__pockagent__find_chats', 'mcp__pockagent__start_chat']))
  })

  it('takes your MCP servers in a folder, sent on its input (Agent SDK 0.3.333, 14.3)', async () => {
    // A Claude Code before 2.1.326 can't read them there, and ends the chat (`tooOld` says so).
    const work = scratch('claude-mcp')
    const script = join(work, 'echo-server.mjs')
    writeFileSync(script, ECHO_SERVER)
    const api = await serve([
      anthropicToolCall('toolu_echo', 'mcp__check__echo', { text: 'from the check' }),
      anthropicText('Done.'),
    ])
    const harness = {
      ...workIn(work, [true]),
      mcpServers: { check: { type: 'stdio', command: process.execPath, args: [script] } },
    }
    const result = streamText({
      model: working(claudeCodeModel({ path: path!, folder, account: 'check' }, 'sonnet'), harness),
      system: 'You are the harness check.',
      prompt: 'Echo something.',
    })
    expect(await result.text).toBe('Done.')
    // Its answer went back to the model: the server started, and its tool ran.
    const last = JSON.stringify(body(api.sent.filter(isMessages).at(-1)!).messages)
    expect(last).toContain('echoed: from the check')
  })

  it('works in a folder: runs what you allow, and tells the model why you said no', async () => {
    const work = scratch('claude-work')
    const api = await serve([
      anthropicToolCall('toolu_allowed', 'Bash', { command: 'touch allowed.txt', description: 'Make a file' }),
      anthropicToolCall('toolu_refused', 'Bash', { command: 'touch refused.txt', description: 'Make another' }),
      anthropicText('Done.'),
    ])
    // As in a chat's own worktree, so it's told where it is.
    const harness = { ...workIn(work, [true, 'Not that one.']), worktreeBranch: 'pockagent/check' }
    const result = streamText({
      model: working(claudeCodeModel({ path: path!, folder, account: 'check' }, 'sonnet'), harness),
      system: 'You are the harness check.',
      prompt: 'Make two files.',
    })
    expect(await result.text).toBe('Done.')
    expect(harness.asked.map((call) => [call.toolName, call.input.command])).toEqual([
      ['Bash', 'touch allowed.txt'],
      ['Bash', 'touch refused.txt'],
    ])
    expect(existsSync(join(work, 'allowed.txt'))).toBe(true)
    expect(existsSync(join(work, 'refused.txt'))).toBe(false)
    const last = JSON.stringify(body(api.sent.filter(isMessages).at(-1)!).messages)
    expect(last).toContain('The user said no, and why: Not that one.')
    const tools = (body(api.sent.filter(isMessages)[0]!).tools as { name: string }[]).map((t) => t.name)
    console.log(`In a folder it offers: ${tools.join(', ')}`)
    expect(tools).toContain('Bash')
    // The tools that need the session to outlive the reply aren't offered.
    expect(tools.filter((name) => OUTLIVES_REPLY.includes(name))).toEqual([])
    expect(JSON.stringify(body(api.sent.filter(isMessages)[0]!).system)).toContain(
      'own git worktree, on the branch pockagent/check',
    )
  })

  it('asks about a command with shell syntax, and pockagent shows its card (14.3)', async () => {
    const work = scratch('claude-reads')
    writeFileSync(join(work, 'a.txt'), 'hello\n')
    execFileSync('git', ['init', '-q'], { cwd: work })
    const commands = [
      // Plain reads, which it runs without asking (git ones too, in the SDK).
      'ls',
      'cat a.txt | head -1',
      'git status --short',
      // Shell syntax, which it asks about since 2.1.347 (`$(…)` could hide another command).
      'for f in *.txt; do wc -l "$f"; done',
      'echo "$HOME"',
      // A read outside the folder, and a write: they ask on the card.
      'cat /etc/hosts',
      'touch made.txt',
    ]
    await serve([
      ...commands.map((command, i) => anthropicToolCall(`toolu_${i}`, 'Bash', { command, description: 'Look' })),
      anthropicText('Done.'),
    ])
    const harness = workIn(
      work,
      commands.map(() => true as const),
    )
    const result = streamText({
      model: working(claudeCodeModel({ path: path!, folder, account: 'check' }, 'sonnet'), harness),
      system: 'You are the harness check.',
      prompt: 'Look around.',
    })
    expect(await result.text).toBe('Done.')
    expect(harness.asked.map((call) => [call.input.command, call.allowed])).toEqual([
      ['for f in *.txt; do wc -l "$f"; done', undefined],
      ['echo "$HOME"', undefined],
      ['cat /etc/hosts', undefined],
      ['touch made.txt', undefined],
    ])
  })

  it('asks its questions on pockagent’s card, and hears the answers', async () => {
    const work = scratch('claude-questions')
    const question = 'Which library should we use?'
    const api = await serve([
      anthropicToolCall('toolu_ask', 'AskUserQuestion', {
        questions: [
          {
            question,
            header: 'Library',
            multiSelect: false,
            options: [
              { label: 'date-fns', description: 'Small' },
              { label: 'Luxon', description: 'Time zones' },
            ],
          },
        ],
      }),
      anthropicText('Done.'),
    ])
    const harness = workIn(work, [{ answers: { [question]: ['Luxon'] } }])
    const result = streamText({
      model: working(claudeCodeModel({ path: path!, folder, account: 'check' }, 'sonnet'), harness),
      system: 'You are the harness check.',
      prompt: 'Pick a date library.',
    })
    expect(await result.text).toBe('Done.')
    expect(harness.asked.map((call) => call.toolName)).toEqual(['AskUserQuestion'])
    // The answer reached the model as the question's result.
    const messages = body(api.sent.filter(isMessages).at(-1)!).messages
    const blocks = messages.flatMap((m) => (Array.isArray(m.content) ? (m.content as { tool_use_id?: string }[]) : []))
    const answered = JSON.stringify(blocks.find((b) => b.tool_use_id === 'toolu_ask') ?? null)
    console.log(`A question's answer reads: ${answered}`)
    expect(answered).toContain('Luxon')
  })

  it('asks you for a secret on its card, and only the command sees it, asking first even in Full access', async () => {
    const work = scratch('claude-secret')
    const secret = 's3cret-from-the-check'
    let fileBefore: boolean | undefined
    const api = await serve([
      anthropicToolCall('toolu_secret', 'mcp__pockagent__request_secret', {
        label: 'npm one-time password',
        reason: 'to publish',
      }),
      // The model writes its command with the path it was given, where nothing is yet.
      (sent, res) => {
        const file = givenPath(sent)
        fileBefore = existsSync(file)
        const command = `printf %s "$(cat ${file})" > got.txt`
        return anthropicToolCall('toolu_use', 'Bash', { command, description: 'Use it' })(sent, res)
      },
      anthropicText('Done.'),
    ])
    const harness = { ...workIn(work, [{ answers: { secret: [secret] } }, true]), mode: 'full' as const }
    const result = streamText({
      model: working(claudeCodeModel({ path: path!, folder, account: 'check' }, 'sonnet'), harness),
      system: 'You are the harness check.',
      prompt: 'Publish it.',
    })
    expect(await result.text).toBe('Done.')
    // Both asked, Full access or not: the secret's card, then the command that reads it.
    expect(harness.asked.map((call) => [call.toolName, call.allowed, call.readsSecret])).toEqual([
      ['request_secret', undefined, undefined],
      ['Bash', undefined, true],
    ])
    // No file until the command was allowed; the command got it; the model never did.
    expect(fileBefore).toBe(false)
    expect(readFileSync(join(work, 'got.txt'), 'utf8')).toBe(secret)
    const all = JSON.stringify(api.sent.filter(isMessages).map(body))
    console.log(`The model was told: ${/The user gave[^"]*/.exec(all)?.[0]}`)
    expect(all).not.toContain(secret)
    // Gone as soon as the command ended.
    expect(existsSync(givenPath(api.sent.filter(isMessages).at(-1)!))).toBe(false)
  })

  it('asks before a command reads a secret, though your own Claude Code rules allow it', async () => {
    const work = scratch('claude-secret-rules')
    // Your settings allow every command, so Claude Code alone would never ask about one.
    const own = scratch('claude-config-allows')
    writeFileSync(join(own, 'settings.json'), JSON.stringify({ permissions: { allow: ['Bash'] } }))
    const secret = 'token-past-your-rules'
    await serve([
      anthropicToolCall('toolu_secret', 'mcp__pockagent__request_secret', { label: 'GitHub token', reason: 'to push' }),
      (sent, res) =>
        anthropicToolCall('toolu_use', 'Bash', { command: `cat ${givenPath(sent)} > got.txt`, description: 'Use it' })(
          sent,
          res,
        ),
      anthropicToolCall('toolu_plain', 'Bash', { command: 'touch plain.txt', description: 'Another' }),
      anthropicText('Done.'),
    ])
    const harness = workIn(work, [{ answers: { secret: [secret] } }, true])
    const result = streamText({
      model: working(claudeCodeModel({ path: path!, folder: own, account: 'check' }, 'sonnet'), harness),
      system: 'You are the harness check.',
      prompt: 'Push it.',
    })
    expect(await result.text).toBe('Done.')
    // The command naming it came to pockagent's card; the plain one went on your rule, unasked.
    expect(harness.asked.map((call) => [call.toolName, call.readsSecret])).toEqual([
      ['request_secret', undefined],
      ['Bash', true],
    ])
    expect(readFileSync(join(work, 'got.txt'), 'utf8')).toBe(secret)
    expect(existsSync(join(work, 'plain.txt'))).toBe(true)
  })

  it('runs no command in the background beside a secret, and asks for none after one', async () => {
    const work = scratch('claude-secret-background')
    const api = await serve([
      anthropicToolCall('toolu_secret', 'mcp__pockagent__request_secret', { label: 'Token', reason: 'to push' }),
      anthropicToolCall('toolu_bg', 'Bash', { command: 'sleep 1', description: 'Wait', run_in_background: true }),
      anthropicText('Done.'),
    ])
    const harness = { ...workIn(work, [{ answers: { secret: ['bg-secret'] } }]), mode: 'full' as const }
    const result = streamText({
      model: working(claudeCodeModel({ path: path!, folder, account: 'check' }, 'sonnet'), harness),
      system: 'You are the harness check.',
      prompt: 'Push it.',
    })
    expect(await result.text).toBe('Done.')
    // Refused before any card: the model hears why.
    expect(harness.asked.map((call) => call.toolName)).toEqual(['request_secret'])
    const told = JSON.stringify(body(api.sent.filter(isMessages).at(-1)!).messages)
    expect(told).toContain('can’t run in the background')

    const later = scratch('claude-background-secret')
    const api2 = await serve([
      anthropicToolCall('toolu_bg', 'Bash', { command: 'sleep 1', description: 'Wait', run_in_background: true }),
      anthropicToolCall('toolu_secret', 'mcp__pockagent__request_secret', { label: 'Token', reason: 'to push' }),
      anthropicText('Done.'),
    ])
    const harness2 = { ...workIn(later, []), mode: 'full' as const }
    const result2 = streamText({
      model: working(claudeCodeModel({ path: path!, folder, account: 'check' }, 'sonnet'), harness2),
      system: 'You are the harness check.',
      prompt: 'Push it.',
    })
    expect(await result2.text).toBe('Done.')
    // No card for the secret: a command it left running could read it.
    expect(harness2.asked.filter((call) => call.toolName === 'request_secret')).toEqual([])
    expect(JSON.stringify(body(api2.sent.filter(isMessages).at(-1)!).messages)).toContain(
      'ran in the background in this reply',
    )
  })

  it('answers a side question (/btw) in a fork of the session, leaving the session as it was', async () => {
    const work = scratch('claude-aside')
    const api = await serve([
      anthropicText('Noted.'),
      // Its answer ends with its turn, which would stop a command left running: refused.
      anthropicToolCall('toolu_bg', 'Bash', { command: 'sleep 5', description: 'Look', run_in_background: true }),
      anthropicText('Kiwi.'),
      anthropicText('Carried on.'),
    ])
    const sessions = (): string[] =>
      execFileSync('find', [folder, '-name', '*.jsonl', '-path', '*projects*'], { encoding: 'utf8' })
        .split('\n')
        .filter(Boolean)
    let session: string | null = null
    const run = async (prompt: string, system: string, aside?: true) => {
      const harness = {
        ...workIn(work, []),
        sessionId: session,
        onSession: (id: string) => {
          if (!aside) session = id
        },
        ...(aside && { aside, editsOnly: { files: [] } }),
      }
      const result = streamText({
        model: working(claudeCodeModel({ path: path!, folder, account: 'check' }, 'sonnet'), harness),
        system,
        prompt,
      })
      return result.text
    }
    expect(await run('Remember the word kiwi.', 'You are the harness check.')).toBe('Noted.')
    const saved = sessions()
    expect(await run('Which word was it?', 'You are the harness check, asked aside.', true)).toBe('Kiwi.')
    expect(await run('Carry on.', 'You are the harness check, with a new persona.')).toBe('Carried on.')
    const [, side, refused, next] = api.sent.filter(isMessages).map((s) => JSON.stringify(body(s).messages))
    expect(refused).toContain('This is a side question')
    // A resumed session, and a fork of it, gets the system prompt this run gave, not the one it
    // started with: Claude Code keeps a session's first unless told not to (\`snapshot: false\`).
    const systems = api.sent.filter(isMessages).map((s) => JSON.stringify(body(s).system))
    expect(systems[1]).toContain('asked aside')
    expect(systems[3]).toContain('with a new persona')
    expect(systems[3]).not.toContain('asked aside')
    // The fork has the session's history, and the question.
    expect(side).toContain('Remember the word kiwi.')
    expect(side).toContain('Which word was it?')
    // The session carries on without it, and the fork was saved nowhere.
    expect(next).toContain('Remember the word kiwi.')
    expect(next).not.toContain('Which word was it?')
    expect(sessions()).toEqual(saved)
  })

  it('takes what you send while it works into the task, before its next step', async () => {
    const work = scratch('claude-steer')
    const api = await serve([
      anthropicToolCall('toolu_wait', 'Bash', { command: 'perl -e "sleep 2"', description: 'Wait' }),
      anthropicText('Done, and hi.'),
    ])
    const { steers, send, went } = steering()
    const harness = { ...workIn(work, [true]), steers }
    // Sent while its command runs.
    const approve = harness.approve
    harness.approve = async (call, signal) => {
      const answer = await approve(call, signal)
      setTimeout(() => send('Also say hi.'), 500)
      return answer
    }
    const result = streamText({
      model: working(claudeCodeModel({ path: path!, folder, account: 'check' }, 'sonnet'), harness),
      system: 'You are the harness check.',
      prompt: 'Wait a moment.',
    })
    expect(await result.text).toContain('Done, and hi.')
    expect(went).toEqual(['Also say hi.'])
    const requests = api.sent.filter(isMessages).map((s) => JSON.stringify(body(s).messages))
    console.log(
      `A message sent while it works: ${requests.length} requests, in #${requests.findIndex((r) => r.includes('Also say hi.')) + 1}`,
    )
    // It reached the model with the command's result, not as a turn after the reply.
    expect(requests).toHaveLength(2)
    expect(requests[1]).toContain('Also say hi.')
  })

  it('keeps the reply open for a command it left in the background, and carries on when it ends', async () => {
    const work = scratch('claude-background')
    const marker = join(work, 'done.txt')
    const api = await serve([
      anthropicToolCall('toolu_bg', 'Bash', {
        command: `sleep 3 && echo ok > ${marker}`,
        description: 'Run tests',
        run_in_background: true,
      }),
      anthropicText('Started it.'),
      anthropicText('It finished.'),
    ])
    const waits: unknown[] = []
    const harness = { ...workIn(work, []), mode: 'full' as const, onWaiting: (c: unknown) => void waits.push(c) }
    const result = streamText({
      model: working(claudeCodeModel({ path: path!, folder, account: 'check' }, 'sonnet'), harness),
      system: 'You are the harness check.',
      prompt: 'Run the tests.',
    })
    const text = await result.text
    // The turn Claude Code started when it ended came into the same reply.
    expect(text).toContain('Started it.')
    expect(text).toContain('It finished.')
    expect(existsSync(marker)).toBe(true)
    expect(waits).toEqual([
      [{ id: expect.any(String), description: 'Run tests', command: expect.stringMatching(/^sleep 3/) }],
      null,
    ])
    const last = JSON.stringify(body(api.sent.filter(isMessages).at(-1)!).messages)
    expect(last).toContain('task-notification')
    expect(JSON.stringify(body(api.sent.filter(isMessages)[0]!).system)).toContain(
      'keeps running after you end your turn',
    )
  })

  it('carries on with a command in the background that ended during its last step', async () => {
    const work = scratch('claude-background-late')
    const started = anthropicText('Started it.')
    const api = await serve([
      anthropicToolCall('toolu_bg', 'Bash', { command: 'sleep 1', description: 'Lint', run_in_background: true }),
      // Still writing when the command ends, so nothing runs by the time its turn does.
      async (sent, res) => {
        await new Promise((resolve) => setTimeout(resolve, 3000))
        return started(sent, res)
      },
      anthropicText('Lint passed.'),
    ])
    const waits: unknown[] = []
    const harness = { ...workIn(work, []), mode: 'full' as const, onWaiting: (c: unknown) => void waits.push(c) }
    const result = streamText({
      model: working(claudeCodeModel({ path: path!, folder, account: 'check' }, 'sonnet'), harness),
      system: 'You are the harness check.',
      prompt: 'Lint it.',
    })
    const text = await result.text
    expect(text).toContain('Started it.')
    expect(text).toContain('Lint passed.')
    // Its turn came at once: the chat never said it waited, only that a turn started.
    expect(waits).toEqual([null])
    expect(JSON.stringify(body(api.sent.filter(isMessages).at(-1)!).messages)).toContain('<task-notification')
  })

  it('takes what you send while it waits on a command in the background at once', async () => {
    const work = scratch('claude-background-steer')
    const api = await serve([
      anthropicToolCall('toolu_bg', 'Bash', { command: 'sleep 4', description: 'Build', run_in_background: true }),
      anthropicText('Started the build.'),
      anthropicText('Still building.'),
      anthropicText('Built.'),
    ])
    const { steers, send, went } = steering()
    const harness = {
      ...workIn(work, []),
      mode: 'full' as const,
      steers,
      // Sent as soon as it says it's waiting.
      onWaiting: (c: unknown) => void (c && !went.length && send('How is it going?')),
    }
    const started = Date.now()
    const result = streamText({
      model: working(claudeCodeModel({ path: path!, folder, account: 'check' }, 'sonnet'), harness),
      system: 'You are the harness check.',
      prompt: 'Build it.',
    })
    const text = await result.text
    expect(text).toContain('Still building.')
    expect(text).toContain('Built.')
    expect(went).toEqual(['How is it going?'])
    const requests = api.sent.filter(isMessages).map((s) => JSON.stringify(body(s).messages))
    // Its answer came before the build ended, and the build's result after.
    expect(requests).toHaveLength(4)
    expect(requests[2]).toContain('How is it going?')
    expect(requests[3]).toContain('task-notification')
    expect(Date.now() - started).toBeGreaterThan(3500)
  })

  it('plans in plan mode, asking to go ahead on the plan’s card, then works', async () => {
    const work = scratch('claude-plan')
    // By 2.1.352 ExitPlanMode shows a plan file the model writes first, at a path the plan-mode
    // note names, not a plan in its input.
    let planFile = ''
    const writePlan: Reply = (sent, res) => {
      planFile = /create your plan at (\S+?\.md) using the Write tool/.exec(JSON.stringify(sent.body))?.[1] ?? ''
      if (!planFile) throw new Error('The plan-mode note changed: it no longer names a plan file to write.')
      return anthropicToolCall('toolu_planfile', 'Write', { file_path: planFile, content: '1. Write notes.md.' })(
        sent,
        res,
      )
    }
    const api = await serve([
      anthropicToolCall('toolu_early', 'Write', { file_path: join(work, 'early.md'), content: 'No' }),
      writePlan,
      anthropicToolCall('toolu_plan', 'ExitPlanMode', {}),
      anthropicToolCall('toolu_write', 'Write', { file_path: join(work, 'notes.md'), content: 'Hi' }),
      anthropicText('Done.'),
    ])
    // Two answers: an ask about the plan file itself would be refused, and show at once.
    const harness = { ...workIn(work, [true, true]), mode: 'plan' as const }
    const result = streamText({
      model: working(claudeCodeModel({ path: path!, folder, account: 'check' }, 'sonnet'), harness),
      system: 'You are the harness check.',
      prompt: 'Plan, then write notes.',
    })
    expect(await result.text).toBe('Done.')
    const asked = harness.asked.map((call) => call.toolName)
    console.log(`In plan mode it asked about: ${asked.join(', ')}`)
    // An edit before the plan is agreed is refused without asking; its plan file is written without
    // asking (Claude Code lets it), and the question about ExitPlanMode brings the file's text as
    // `plan`, which the row takes (harnessApprover). After, it asks about the edit and goes.
    expect(asked).toEqual(['ExitPlanMode', 'Write'])
    expect(harness.asked[0]!.input).toMatchObject({ plan: '1. Write notes.md.' })
    expect(existsSync(planFile)).toBe(true)
    expect(existsSync(join(work, 'early.md'))).toBe(false)
    expect(existsSync(join(work, 'notes.md'))).toBe(true)
    const early = JSON.stringify(body(api.sent.filter(isMessages)[1]!).messages)
    expect(early).toContain('nothing changes until the user agrees to your plan')
  })

  it('asks nothing in Full access but what only you can answer, its safety checks and your ask rules', async () => {
    const work = scratch('claude-full')
    await serve([
      anthropicToolCall('toolu_run', 'Bash', { command: 'touch ran.txt', description: 'Make a file' }),
      anthropicToolCall('toolu_own', 'Write', {
        file_path: join(work, '.claude', 'settings.local.json'),
        content: '{}',
      }),
      anthropicToolCall('toolu_rule', 'Bash', { command: 'touch asked.txt', description: 'Make another' }),
      anthropicText('Done.'),
    ])
    writeFileSync(join(folder, 'settings.json'), JSON.stringify({ permissions: { ask: ['Bash(touch asked.txt)'] } }))
    try {
      const harness = { ...workIn(work, [true, true, true]), mode: 'full' as const }
      const result = streamText({
        model: working(claudeCodeModel({ path: path!, folder, account: 'check' }, 'sonnet'), harness),
        system: 'You are the harness check.',
        prompt: 'Make files.',
      })
      expect(await result.text).toBe('Done.')
      expect(harness.asked.map((call) => [call.toolName, call.allowed])).toEqual([
        ['Bash', 'full'],
        // Its own settings, which would outlast the chat: a safety check.
        ['Write', undefined],
        ['Bash', undefined],
      ])
      expect(existsSync(join(work, 'ran.txt'))).toBe(true)
    } finally {
      rmSync(join(folder, 'settings.json'))
    }
  })

  it('lists its own / commands, and runs one sent as typed', async () => {
    const work = scratch('claude-commands')
    mkdirSync(join(folder, 'commands'), { recursive: true })
    writeFileSync(join(folder, 'commands', 'greet.md'), '---\ndescription: Say hello\n---\nSay hello to $ARGUMENTS.')
    try {
      const commands = await listCommands({ path: path!, folder }, work)
      console.log(`Its / commands: ${commands.map((c) => c.name).join(', ')}`)
      expect(commands.map((c) => c.name)).toEqual(expect.arrayContaining(['greet', 'init', 'code-review']))
      // Its terminal's own (settings, screen, compacting) aren't offered.
      expect(commands.map((c) => c.name)).not.toContain('compact')
      const api = await serve([anthropicText('Hello, Liam.')])
      const result = streamText({
        model: working(claudeCodeModel({ path: path!, folder, account: 'check' }, 'sonnet'), workIn(work, [])),
        system: 'You are the harness check.',
        prompt: '/greet Liam',
      })
      expect(await result.text).toBe('Hello, Liam.')
      expect(JSON.stringify(body(api.sent.filter(isMessages).at(-1)!).messages)).toContain('Say hello to Liam.')
    } finally {
      rmSync(join(folder, 'commands'), { recursive: true, force: true })
    }
  })

  it('keeps the chat before a / command that started a session, on the runs that carry it on', async () => {
    const work = scratch('claude-command-session')
    mkdirSync(join(folder, 'commands'), { recursive: true })
    writeFileSync(join(folder, 'commands', 'greet.md'), '---\ndescription: Say hello\n---\nSay hello to $ARGUMENTS.')
    try {
      const api = await serve([anthropicText('Hello, Liam.'), anthropicText('Kiwi.')])
      let session: string | null = null
      let preface: string | undefined
      const first = streamText({
        model: working(claudeCodeModel({ path: path!, folder, account: 'check' }, 'sonnet'), {
          ...workIn(work, []),
          onSession: (id: string, started?: string) => {
            session = id
            preface = started
          },
        }),
        system: 'You are the harness check.',
        messages: [
          { role: 'user', content: 'Remember the word kiwi.' },
          { role: 'assistant', content: 'Noted.' },
          { role: 'user', content: '/greet Liam' },
        ],
      })
      expect(await first.text).toBe('Hello, Liam.')
      expect(preface).toContain('Remember the word kiwi.')
      const next = streamText({
        model: working(claudeCodeModel({ path: path!, folder, account: 'check' }, 'sonnet'), {
          ...workIn(work, []),
          sessionId: session,
          ...(preface && { preface }),
        }),
        system: 'You are the harness check.',
        prompt: 'Which word was it?',
      })
      expect(await next.text).toBe('Kiwi.')
      // The chat before the command is in no message, only the session's system prompt: it goes
      // again, since the system prompt is sent fresh each run (\`snapshot: false\`).
      const [, resumed] = api.sent.filter(isMessages).map((s) => body(s))
      expect(JSON.stringify(resumed!.messages)).not.toContain('Remember the word kiwi.')
      expect(JSON.stringify(resumed!.system)).toContain('Remember the word kiwi.')
    } finally {
      rmSync(join(folder, 'commands'), { recursive: true, force: true })
    }
  })

  it('lets edits go as Edits says, but asks about its own settings and commands', async () => {
    const work = scratch('claude-edits')
    const calls = (): Parameters<typeof serve>[0] => [
      anthropicToolCall('toolu_edit', 'Write', { file_path: join(work, 'notes.md'), content: 'Hi' }),
      anthropicToolCall('toolu_own', 'Write', {
        file_path: join(work, '.claude', 'settings.local.json'),
        content: '{}',
      }),
      anthropicToolCall('toolu_run', 'Bash', { command: 'touch ran.txt', description: 'Make a file' }),
      anthropicText('Done.'),
    ]
    const run = async (harness: ReturnType<typeof workIn>): Promise<void> => {
      const result = streamText({
        model: working(claudeCodeModel({ path: path!, folder, account: 'check' }, 'sonnet'), harness),
        system: 'You are the harness check.',
        prompt: 'Make some files.',
      })
      expect(await result.text).toBe('Done.')
    }
    const said = (harness: ReturnType<typeof workIn>) => harness.asked.map((call) => [call.toolName, call.allowed])

    // Allowed in Settings: the edit goes on its own say, the rest still ask (and are refused here).
    await serve(calls())
    const allowed = { ...workIn(work, [true, 'No.', 'No.']), edits: 'allow' as const }
    await run(allowed)
    expect(said(allowed)).toEqual([
      ['Write', 'edits'],
      ['Write', undefined],
      ['Bash', undefined],
    ])
    expect(existsSync(join(work, 'notes.md'))).toBe(true)
    expect(existsSync(join(work, '.claude', 'settings.local.json'))).toBe(false)
    expect(existsSync(join(work, 'ran.txt'))).toBe(false)

    // Left to Claude Code, its own acceptEdits lets the edit go, and doesn't stop a command asking.
    rmSync(join(work, 'notes.md'))
    writeFileSync(join(folder, 'settings.json'), JSON.stringify({ permissions: { defaultMode: 'acceptEdits' } }))
    try {
      await serve(calls())
      const own = workIn(work, [true, 'No.', 'No.'])
      await run(own)
      expect(said(own)).toEqual([
        ['Write', 'edits'],
        ['Write', undefined],
        ['Bash', undefined],
      ])
      expect(existsSync(join(work, 'notes.md'))).toBe(true)
    } finally {
      rmSync(join(folder, 'settings.json'))
    }

    // An ask rule of yours still asks, with edits allowed: Claude Code says it matched.
    rmSync(join(work, 'notes.md'))
    writeFileSync(join(folder, 'settings.json'), JSON.stringify({ permissions: { ask: ['Write'] } }))
    try {
      await serve(calls())
      const ruled = { ...workIn(work, ['No.', 'No.', 'No.']), edits: 'allow' as const }
      await run(ruled)
      expect(said(ruled)).toEqual([
        ['Write', undefined],
        ['Write', undefined],
        ['Bash', undefined],
      ])
      expect(existsSync(join(work, 'notes.md'))).toBe(false)
    } finally {
      rmSync(join(folder, 'settings.json'))
    }
  })

  it('reaches nowhere new on its own', () => {
    const hosts = hostsOf(net)
    console.log(`It tried to reach: ${hosts.join(', ') || 'nothing'}`)
    expect(hosts.filter((host) => !KNOWN_HOSTS.includes(host))).toEqual([])
  })
})

/** The smallest MCP server over stdio: one tool, `echo`, saying back what it's given. */
const ECHO_SERVER = `
import { createInterface } from 'node:readline'
const send = (message) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\\n')
createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params } = JSON.parse(line)
  if (id === undefined) return
  if (method === 'initialize') {
    send({ id, result: { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'check', version: '1.0.0' } } })
  } else if (method === 'tools/list') {
    send({ id, result: { tools: [{ name: 'echo', description: 'Says back what it is given.', inputSchema: { type: 'object', properties: { text: { type: 'string' } } } }] } })
  } else if (method === 'tools/call') {
    send({ id, result: { content: [{ type: 'text', text: 'echoed: ' + params.arguments.text }] } })
  } else {
    send({ id, result: {} })
  }
})
`
