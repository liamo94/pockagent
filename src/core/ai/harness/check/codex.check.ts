import { execFileSync } from 'node:child_process'
import { SKILL_KEY } from '../../skills/skill-key'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { streamText } from 'ai'
import { codexModel, findCodex, listModels, listSkills, readAccount, threadSettings } from '../codex/cli'
import { openCodex } from '../codex/app-server'
import type { CodexModel } from '../codex/model'
import { z } from 'zod'
import { defineTool } from '../../tools/tool'
import { fakeServer, type FakeServer, type NoNetwork, type Sent } from './fake-servers'
import { isResponses, openaiCall, openaiShell, openaiText } from './openai'
import { hostsOf, isolate, scratch, steering, workIn, working } from './setup'

/**
 * The harness check for Codex (12.6): the `codex` you have installed, driven by pockagent's own
 * code (codex/cli.ts) over `codex app-server`, against a fake Responses API. It checks what
 * pockagent relies on: the account it reads, the model list, the stream it shows, what plain chat
 * sends, and the approval question in a folder. Run with `pnpm harness:check`, before upgrading
 * Codex. See docs/harness-check.md.
 */

/** Where it may go on its own, as checked: plugins and skills from GitHub, and ChatGPT. */
const KNOWN_HOSTS = ['github.com', 'api.github.com', 'chatgpt.com']

/**
 * The tools plain chat still offers, as checked: editing, which its read-only sandbox refuses, and
 * finding a deferred one, such as asking you a question (`refusal` answers it with nothing). A new
 * one fails, to decide whether PLAIN_CHAT turns it off.
 */
const PLAIN_CHAT_TOOLS = ['apply_patch', 'tool_search', 'message_user']

/** The `codex` you have installed, or another to try before upgrading (`HARNESS_CODEX`). */
const path = process.env.HARNESS_CODEX || (await findCodex())
/**
 * The model to work in a folder with. Codex's newest models have their tools built in and call them
 * by writing code (`functions.exec`), which a fake API can't script; GPT-5.5 is still sent its tools
 * as functions. The approval questions pockagent answers are the same either way.
 */
const WORK_MODEL = 'gpt-5.5'
let net: NoNetwork
let server: FakeServer | undefined
/** Codex's models, by ID. Its first is the one to chat with, since what it's sent depends on the model. */
let models: string[] = []
/** Its own home (`CODEX_HOME`), so none of your settings or your login come into it. */
const home = scratch('codex-home')
const body = (sent: Sent) =>
  sent.body as Record<string, unknown> & { tools?: { name?: string; type?: string }[]; input: unknown[] }
/**
 * The tools a request offers: those sent as tools, and the namespaces it lists in a `<tools>`
 * message for the model to look up when it needs them (Codex calls them deferred).
 */
function toolsOf(sent: Sent): string[] {
  const listed = /<tools>([\s\S]*?)<\/tools>/.exec(JSON.stringify(body(sent).input).replace(/\\n/g, '\n'))?.[1] ?? ''
  const deferred = [...listed.matchAll(/^- ([\w-]+):/gm)].map((match) => match[1]!)
  return [...(body(sent).tools ?? []).map((t) => t.name ?? t.type ?? '?'), ...deferred]
}

/**
 * A fake API answering with `replies`, for one test. Codex reads where to send from its config
 * each time it starts, and plain chat starts it afresh. `config` adds lines at the top of the
 * config, as your own settings would be.
 */
async function serve(replies: Parameters<typeof fakeServer>[1], config: string[] = []): Promise<FakeServer> {
  await server?.close()
  server = await fakeServer(isResponses, replies)
  writeFileSync(
    join(home, 'config.toml'),
    [
      'model_provider = "check"',
      ...config,
      '[model_providers.check]',
      'name = "check"',
      `base_url = "${server.url}/v1"`,
      'wire_api = "responses"',
      'requires_openai_auth = false',
    ].join('\n'),
  )
  return server
}

/** The path request_secret's result gave the model, from what was sent to the API. */
function givenPath(sent: Sent): string {
  const file = /Name (\S+) in the command that needs it/.exec(JSON.stringify(body(sent).input))?.[1]
  if (!file) throw new Error('The model wasn’t given a path.')
  return file
}

describe.skipIf(!path)('Codex', () => {
  beforeAll(async () => {
    net = await isolate()
    process.env.CODEX_HOME = home
    await serve([])
    models = (await listModels({ path: path! })).map((m) => m.modelId)
  })
  afterAll(async () => {
    await server?.close()
    await net?.close()
  })

  it('says its version', () => {
    const version = execFileSync(path!, ['--version'], { encoding: 'utf8' }).trim()
    console.log(`${version}, at ${path}`)
    expect(version).toMatch(/\d+\.\d+\.\d+/)
  })

  it('says it isn’t signed in with ChatGPT (readAccount)', async () => {
    await expect(readAccount(path!)).rejects.toThrow('isn’t signed in with ChatGPT')
  })

  it('lists its models, with thinking levels (listModels)', async () => {
    const models = await listModels({ path: path! })
    console.log(`Models: ${models.map((m) => m.modelId).join(', ')}`)
    expect(models.length).toBeGreaterThan(0)
    for (const model of models) expect(model.name, model.modelId).toBeTruthy()
    expect(models.some((m) => m.capabilities?.reasoningLevels?.length)).toBe(true)
  })

  it('streams a chat’s reply and its usage, sending our instructions and the effort', async () => {
    const api = await serve([openaiText('Hello from the check.')])
    // The fake API answers at once, so the first words' wait is Codex's own start (12.15).
    const started = performance.now()
    let firstWords: number | undefined
    const result = streamText({
      model: codexModel({ path: path!, account: 'check' }, models[0]!),
      system: 'You are the harness check.',
      prompt: 'Say hello.',
      reasoning: 'high',
      onChunk: ({ chunk }) => {
        if (chunk.type === 'text-delta' || chunk.type === 'reasoning-delta') firstWords ??= performance.now() - started
      },
    })
    expect(await result.text).toBe('Hello from the check.')
    console.log(`Codex's first words came ${Math.round(firstWords!)} ms after asking, from an API that answers at once`)
    const usage = await result.usage
    expect(usage.inputTokens).toBe(20)
    expect(usage.outputTokens).toBe(7)

    const sent = api.sent.filter(isResponses)
    expect(sent).toHaveLength(1)
    const request = body(sent[0]!)
    console.log(`A chat sends: model ${String(request.model)}, tools ${toolsOf(sent[0]!).join(', ') || 'none'}`)
    expect(request.model).toBe(models[0])
    expect(request.reasoning).toMatchObject({ effort: 'high' })
    expect(JSON.stringify(request.input)).toContain('You are the harness check.')
    expect(JSON.stringify(request.input)).toContain('Say hello.')
    // Its commands, subagents, web search and the rest stay off (PLAIN_CHAT in codex/cli.ts).
    expect(toolsOf(sent[0]!).filter((tool) => !PLAIN_CHAT_TOOLS.includes(tool))).toEqual([])
  })

  it('lists its own skills, and loads one sent as its skill input ($ menu)', async () => {
    const dir = join(home, 'skills', 'check-skill')
    mkdirSync(dir, { recursive: true })
    const file = join(dir, 'SKILL.md')
    writeFileSync(file, '---\nname: check-skill\ndescription: For the harness check.\n---\nSay check-skill-teal.\n')
    try {
      const listed = await listSkills({ path: path! }, scratch('codex-skills'))
      expect(listed).toContainEqual(
        expect.objectContaining({ name: 'check-skill', description: 'For the harness check.' }),
      )
      const at = listed.find((s) => s.name === 'check-skill')!.path
      const api = await serve([openaiText('Teal.')])
      // As build-context writes a Codex skill picked with `$`; codex/model.ts sends it as `skill`.
      const result = streamText({
        model: codexModel({ path: path!, account: 'check' }, models[0]!),
        prompt: `Use it.\n<skill name="check-skill" path="${at}" key="${SKILL_KEY}">\nOur copy, not sent.\n</skill>`,
      })
      expect(await result.text).toBe('Teal.')
      const input = JSON.stringify(body(api.sent.filter(isResponses)[0]!).input)
      expect(input).toContain('Say check-skill-teal.')
      expect(input).not.toContain('Our copy, not sent.')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('leaves your Codex memories out of a chat, even with them on (PLAIN_CHAT)', async () => {
    // Codex adds memories/memory_summary.md to every thread's instructions once `memories` is on,
    // and 0.179 can fill it from Claude Code's memory (`external_agent_memory_import`).
    const memories = join(home, 'memories')
    mkdirSync(memories, { recursive: true })
    writeFileSync(join(memories, 'memory_summary.md'), 'The user’s favourite colour is check-memory-teal.')
    try {
      const api = await serve([openaiText('Hello.')], ['[features]', 'memories = true'])
      const result = streamText({
        model: codexModel({ path: path!, account: 'check' }, models[0]!),
        system: 'You are the harness check.',
        prompt: 'Say hello.',
      })
      expect(await result.text).toBe('Hello.')
      const sent = api.sent.filter(isResponses)
      expect(sent.length).toBeGreaterThan(0)
      expect(JSON.stringify(sent.map((s) => s.body))).not.toContain('check-memory-teal')
    } finally {
      rmSync(memories, { recursive: true, force: true })
    }
  })

  it('works in a folder: runs what you allow, and tells the model why you said no', async ({ skip }) => {
    if (!models.includes(WORK_MODEL))
      skip(`Codex no longer offers ${WORK_MODEL}: pick another model whose tools are functions`)
    const work = scratch('codex-work')
    const api = await serve(
      [
        openaiShell('call_allowed', 'touch allowed.txt'),
        openaiShell('call_refused', 'touch refused.txt'),
        // Why you said no arrives as a message in the turn (`turn/steer`), before or after its
        // reply.
        openaiText('Done.'),
        openaiText('Done.'),
      ],
      // Your Codex set to its own reviewer (#552): each command still asks you, on the card, and
      // no review goes to the model (it would take one of the replies above).
      ['approvals_reviewer = "auto_review"'],
    )
    // As in a chat's own worktree, so it's told where it is.
    const harness = { ...workIn(work, [true, 'Not that one.']), worktreeBranch: 'pockagent/check' }
    const result = streamText({
      model: working(codexModel({ path: path!, account: 'check' }, WORK_MODEL), harness),
      system: 'You are the harness check.',
      prompt: 'Make two files.',
    })
    expect(await result.text).toContain('Done.')
    expect(harness.asked.map((call) => [call.toolName, call.input.command])).toEqual([
      ['shell', 'touch allowed.txt'],
      ['shell', 'touch refused.txt'],
    ])
    expect(existsSync(join(work, 'allowed.txt'))).toBe(true)
    expect(existsSync(join(work, 'refused.txt'))).toBe(false)
    const said = JSON.stringify(api.sent.filter(isResponses).map((sent) => body(sent).input))
    expect(said).toContain('Not that one.')
    expect(said).toContain('own git worktree, on the branch pockagent/check')
    console.log(`In a folder it offers: ${toolsOf(api.sent.filter(isResponses)[0]!).join(', ')}`)
  })

  it('leaves each approval to you, not its own reviewer, even with your Codex set to it (#552)', async ({ skip }) => {
    if (!models.includes(WORK_MODEL))
      skip(`Codex no longer offers ${WORK_MODEL}: pick another model whose tools are functions`)
    // Codex 0.180 picks its reviewer (`auto_review`, a model call that decides) by itself for some
    // workspace-write threads, and your config.toml may name it. Each thread pockagent starts or
    // resumes says `user`, and Codex reports who it will ask.
    await serve([openaiText('Hi.')], ['approvals_reviewer = "auto_review"'])
    const work = scratch('codex-reviewer')
    const harness = workIn(work, [])
    const threads = {
      chat: undefined,
      default: harness,
      plan: { ...harness, mode: 'plan' as const },
      full: { ...harness, mode: 'full' as const },
      editsOnly: { ...harness, editsOnly: { files: [] } },
    }
    const reviewers: Record<string, unknown> = {}
    let kept: string | undefined
    const codex = await openCodex(path!, { ...process.env }, work)
    try {
      for (const [name, at] of Object.entries(threads)) {
        const started = await codex.request<{ approvalsReviewer: unknown }>('thread/start', {
          model: WORK_MODEL,
          ...threadSettings(null, 'You are the harness check.', at),
          ephemeral: true,
        })
        reviewers[name] = started.approvalsReviewer
      }
      // A thread kept from an earlier reply, started with no reviewer named: your config's.
      const ended = new Promise<void>((resolve) =>
        codex.onNotification((method) => method === 'turn/completed' && resolve()),
      )
      const before = await codex.request<{ thread: { id: string }; approvalsReviewer: unknown }>('thread/start', {
        model: WORK_MODEL,
        cwd: work,
        approvalPolicy: 'untrusted',
        sandbox: 'workspace-write',
      })
      reviewers.before = before.approvalsReviewer
      kept = before.thread.id
      await codex.request('turn/start', { threadId: kept, input: [{ type: 'text', text: 'Say hi.' }] })
      await ended
    } finally {
      codex.close()
    }
    // The next reply resumes it, in an app-server of its own, as pockagent does.
    const next = await openCodex(path!, { ...process.env }, work)
    try {
      const resumed = await next.request<{ approvalsReviewer: unknown }>('thread/resume', {
        threadId: kept!,
        model: WORK_MODEL,
        ...threadSettings(null, 'You are the harness check.', harness),
      })
      reviewers.resumed = resumed.approvalsReviewer
    } finally {
      next.close()
    }
    console.log(`Approvals go to: ${JSON.stringify(reviewers)}`)
    expect(reviewers).toEqual({
      ...Object.fromEntries(Object.keys(threads).map((name) => [name, 'user'])),
      before: 'auto_review',
      resumed: 'user',
    })
  })

  it('takes what you send while it works into the turn (turn/steer)', async ({ skip }) => {
    if (!models.includes(WORK_MODEL))
      skip(`Codex no longer offers ${WORK_MODEL}: pick another model whose tools are functions`)
    const work = scratch('codex-steer')
    const api = await serve([openaiShell('call_wait', 'perl -e "sleep 2"'), openaiText('Done, and hi.')])
    const { steers, send, went } = steering()
    const harness = { ...workIn(work, [true]), steers }
    const approve = harness.approve
    harness.approve = async (call, signal) => {
      const answer = await approve(call, signal)
      setTimeout(() => send('Also say hi.'), 500)
      return answer
    }
    const result = streamText({
      model: working(codexModel({ path: path!, account: 'check' }, WORK_MODEL), harness),
      system: 'You are the harness check.',
      prompt: 'Wait a moment.',
    })
    expect(await result.text).toContain('Done, and hi.')
    expect(went).toEqual(['Also say hi.'])
    const requests = api.sent.filter(isResponses).map((sent) => JSON.stringify(body(sent).input))
    console.log(
      `A message sent while it works: ${requests.length} requests, in #${requests.findIndex((r) => r.includes('Also say hi.')) + 1}`,
    )
    expect(requests).toHaveLength(2)
    expect(requests[1]).toContain('Also say hi.')
  })

  it('takes our tools from pockagent’s own server (15.12), asking pockagent, not you', async () => {
    const echo = defineTool({
      name: 'echo',
      description: 'Says the text back.',
      inputSchema: z.object({ text: z.string() }),
      needsApproval: false,
      // As start_chat: no card until the reply reads outside text, so pockagent is asked each time.
      asksAfterOutside: true,
      execute: async ({ text }: { text: string }) => `Echo: ${text}`,
    })
    const api = await serve([openaiCall('call_ours', 'mcp__pockagent', 'echo', { text: 'hi' }), openaiText('Done.')])
    const asked: string[] = []
    const model = (codexModel({ path: path!, account: 'check' }, WORK_MODEL) as CodexModel).withWeb({
      search: false,
      fetch: false,
      tools: [echo],
      approve: async (call) => {
        asked.push(`${call.toolName} ${call.toolCallId} ${call.allowed}`)
        return { allow: true }
      },
    })
    const result = streamText({ model, system: 'You are the harness check.', prompt: 'Echo hi.' })
    const calls: string[] = []
    for await (const part of result.fullStream)
      if (part.type === 'tool-result') calls.push(`${part.toolName}: ${JSON.stringify(part.output)}`)
    const sent = api.sent.filter(isResponses)
    // Listed under the server's own line until the model looks them up (Codex defers MCP tools).
    const listed = JSON.stringify(body(sent[0]!).input)
    console.log(`Our tools are offered as: ${/mcp__pockagent[^\\]*/.exec(listed)?.[0] ?? 'not at all'}`)
    expect(listed).toContain('mcp__pockagent: Tools from pockagent, the app this chat is in: echo.')
    // Run through our server, without Codex asking (`default_tools_approval_mode`), and shown by name.
    expect(calls).toEqual(['echo: "Echo: hi"'])
    expect(asked).toEqual(['echo call_ours no-ask'])
  })

  it('asks you for a secret on its card, and only the command sees it, asking first even in Full access (15.12b)', async ({
    skip,
  }) => {
    if (!models.includes(WORK_MODEL))
      skip(`Codex no longer offers ${WORK_MODEL}: pick another model whose tools are functions`)
    const work = scratch('codex-secret')
    const secret = 's3cret-from-the-check'
    let fileBefore: boolean | undefined
    let fileAfter: boolean | undefined
    const api = await serve([
      openaiCall('call_secret', 'mcp__pockagent', 'request_secret', {
        label: 'npm one-time password',
        reason: 'to publish',
      }),
      // The model writes its command with the path it was given, where nothing is yet.
      (sent, res) => {
        const file = givenPath(sent)
        fileBefore = existsSync(file)
        return openaiShell('call_use', `printf %s "$(cat ${file})" > got.txt`)(sent, res)
      },
      // Asked once the command ended, while the reply goes on.
      (sent, res) => {
        fileAfter = existsSync(givenPath(sent))
        return openaiText('Done.')(sent, res)
      },
    ])
    const harness = { ...workIn(work, [{ answers: { secret: [secret] } }, true]), mode: 'full' as const }
    const result = streamText({
      model: working(codexModel({ path: path!, account: 'check' }, WORK_MODEL), harness),
      system: 'You are the harness check.',
      prompt: 'Publish it.',
    })
    expect(await result.text).toBe('Done.')
    // Both asked, Full access or not: the secret's card, then the command that reads it, through
    // our hooks (trusted by their hash: without them, request_secret refuses).
    expect(harness.asked.map((call) => [call.toolName, call.allowed, call.readsSecret])).toEqual([
      ['request_secret', undefined, undefined],
      ['shell', undefined, true],
    ])
    // No file until the command was allowed; the command got it; the model never did.
    expect(fileBefore).toBe(false)
    expect(readFileSync(join(work, 'got.txt'), 'utf8')).toBe(secret)
    const all = JSON.stringify(api.sent.filter(isResponses).map(body))
    console.log(`The model was told: ${/The user gave[^"\\]*/.exec(all)?.[0]}`)
    expect(all).not.toContain(secret)
    // Gone as soon as the command ended, before the reply did.
    expect(fileAfter).toBe(false)
  })

  it('takes our tools at work in the Default mode, and again when it resumes the thread (15.12 review)', async ({
    skip,
  }) => {
    if (!models.includes(WORK_MODEL))
      skip(`Codex no longer offers ${WORK_MODEL}: pick another model whose tools are functions`)
    const echo = defineTool({
      name: 'echo',
      description: 'Says the text back.',
      inputSchema: z.object({ text: z.string() }),
      needsApproval: false,
      asksAfterOutside: true,
      execute: async ({ text }: { text: string }) => `Echo: ${text}`,
    })
    await serve([
      openaiCall('call_one', 'mcp__pockagent', 'echo', { text: 'one' }),
      openaiText('One.'),
      openaiCall('call_two', 'mcp__pockagent', 'echo', { text: 'two' }),
      openaiText('Two.'),
    ])
    const work = scratch('codex-ours-resume')
    let session: string | null = null
    const run = async () => {
      // The Default mode: no mode, so Codex runs with approvals (`untrusted`), our server's tools
      // left to pockagent all the same.
      const harness = {
        ...workIn(work, []),
        sessionId: session,
        onSession: (id: string) => (session = id),
        tools: [echo],
      }
      const result = streamText({
        model: working(codexModel({ path: path!, account: 'check' }, WORK_MODEL), harness),
        system: 'You are the harness check.',
        prompt: 'Echo it.',
      })
      const calls: string[] = []
      for await (const part of result.fullStream)
        if (part.type === 'tool-result') calls.push(`${part.toolName}: ${JSON.stringify(part.output)}`)
      return { calls, asked: harness.asked.map((call) => `${call.toolName} ${call.toolCallId} ${call.allowed}`) }
    }
    expect(await run()).toEqual({ calls: ['echo: "Echo: one"'], asked: ['echo call_one no-ask'] })
    expect(session).not.toBeNull()
    expect(await run()).toEqual({ calls: ['echo: "Echo: two"'], asked: ['echo call_two no-ask'] })
  })

  it('answers a side question (/btw) in a fork of the thread, leaving the thread as it was', async ({ skip }) => {
    if (!models.includes(WORK_MODEL)) skip(`Codex no longer offers ${WORK_MODEL}`)
    const api = await serve([openaiText('Noted.'), openaiText('Kiwi.'), openaiText('Carried on.')])
    const work = scratch('codex-aside')
    let session: string | null = null
    const run = async (prompt: string, aside?: true) => {
      const harness = {
        ...workIn(work, []),
        sessionId: session,
        onSession: (id: string) => {
          if (!aside) session = id
        },
        ...(aside && { aside, editsOnly: { files: [] } }),
      }
      const result = streamText({
        model: working(codexModel({ path: path!, account: 'check' }, WORK_MODEL), harness),
        system: 'You are the harness check.',
        prompt,
      })
      return result.text
    }
    expect(await run('Remember the word kiwi.')).toBe('Noted.')
    const thread = session
    expect(await run('Which word was it?', true)).toBe('Kiwi.')
    expect(session).toBe(thread)
    expect(await run('Carry on.')).toBe('Carried on.')
    const [, side, next] = api.sent.filter(isResponses).map((s) => JSON.stringify(body(s).input))
    expect(side).toContain('Remember the word kiwi.')
    expect(side).toContain('Which word was it?')
    expect(next).toContain('Remember the word kiwi.')
    expect(next).not.toContain('Which word was it?')
  })

  it('does /code-review as its own review of the changes, then what was typed after it', async ({ skip }) => {
    if (!models.includes(WORK_MODEL)) skip(`Codex no longer offers ${WORK_MODEL}`)
    const work = scratch('codex-review')
    const git = (...args: string[]) => execFileSync('git', args, { cwd: work })
    git('init', '-q')
    writeFileSync(join(work, 'avg.js'), 'export const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length\n')
    git('add', '.')
    git('-c', 'user.email=check@example.com', '-c', 'user.name=Check', 'commit', '-qm', 'avg')
    writeFileSync(join(work, 'avg.js'), 'export const avg = (xs) => xs.reduce((a, b) => a + b, 0) / (xs.length - 1)\n')
    // The reviewer answers as JSON, which Codex turns into the review it shows.
    const findings = {
      findings: [
        {
          title: '[P1] Divide by the length',
          body: 'Dividing by one less than the length gives the wrong average.',
          confidence_score: 0.9,
          priority: 1,
          code_location: { absolute_file_path: join(work, 'avg.js'), line_range: { start: 1, end: 1 } },
        },
      ],
      overall_correctness: 'patch is incorrect',
      overall_explanation: 'The average is wrong.',
      overall_confidence_score: 0.9,
    }
    const api = await serve([openaiText(JSON.stringify(findings)), openaiText('Followed up.')])
    const result = streamText({
      model: working(codexModel({ path: path!, account: 'check' }, WORK_MODEL), workIn(work, [])),
      system: 'You are the harness check.',
      prompt: '/code-review mind the division',
    })
    const text = await result.text
    expect(text).toContain('Divide by the length')
    expect(text).toContain('Followed up.')
    const [review, followUp] = api.sent.filter(isResponses).map((s) => JSON.stringify(body(s).input))
    // Codex's own review prompt about the changes, not the command; then what was typed after it.
    expect(review).not.toContain('/code-review')
    expect(followUp).toContain('mind the division')
  })

  it('reaches nowhere new on its own', () => {
    const hosts = hostsOf(net)
    console.log(`It tried to reach: ${hosts.join(', ') || 'nothing'}`)
    expect(hosts.filter((host) => !KNOWN_HOSTS.includes(host))).toEqual([])
  })
})
