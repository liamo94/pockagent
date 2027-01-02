import { execFile } from 'node:child_process'
import { accessSync, constants, mkdtempSync, realpathSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { promisify } from 'node:util'
import type { LanguageModelV4 } from '@ai-sdk/provider'
import type { ModelInfo } from '@shared/types'
import { codexAnswers, questionsOf } from '@shared/questions'
import { PROMPTS } from '../../prompts'
import { claudeToolScope } from '../claude-code/tools'
import { openCodex, type CodexConnection } from './app-server'
import { CodexModel, codexModelInfo, type CodexEvent, type RunCodex } from './model'
import { codexItemCall, unwrapCommand } from './tools'
import { codexTrusts, folderInstructions, repoRootOf } from '../trust'
import { howOursAsk, serveOurTools, type OurAsk } from '../our-server'
import { ReplySecrets, requestSecretTool, secretAnswer } from '../../tools/request-secret'
import { REQUEST_SECRET_TOOL, SECRET_ANSWER } from '@shared/secret-request'
import { alwaysAsks } from '../../tools/approval'
import { CodexSecretGate, SECRET_HOOK_COMMAND, SECRET_HOOKS } from './secret-gate'
import { readsOutside } from '../claude-code/tools'
import { MAKE_IMAGE_TOOL } from '@shared/made-images'
import { log } from '../../../problems/log'
import { reviewTarget } from '../../../folders/review-diff'
import {
  editableIn,
  editsOnlyAllows,
  EDITS_ONLY_OTHER_FILE,
  EDITS_ONLY_REFUSED,
  OUR_SERVER,
  worktreeNote,
  type HarnessWeb,
  type HarnessWork,
} from '../work'

/**
 * Codex (9.13): chat with your ChatGPT plan through the `codex` app you've installed and signed in
 * to, as Claude Code does with your Claude plan. pockagent never sees your login: it runs
 * `codex app-server`, and Codex signs in on its own. Plain chat runs in an empty folder, reading
 * only; working in a folder, Codex's sandbox keeps it there, and its edits and commands ask first.
 */

/** Where Codex is installed and who it's signed in as: saved in state.json once you connect. */
export interface CodexSetup {
  path: string
  /** e.g. "Plus plan", shown in Settings. */
  account: string
  email?: string
}

const run = promisify(execFile)

/** Codex.app carries its own `codex`; used when none is installed on your PATH. */
const APP_CODEX = '/Applications/Codex.app/Contents/Resources/codex'

const isExecutable = (path: string): boolean => {
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/** A `codex` on your login shell's PATH (Homebrew, npm), else Codex.app's own. */
export async function findCodex(): Promise<string | null> {
  try {
    const shell = process.env.SHELL || '/bin/zsh'
    const { stdout } = await run(shell, ['-ilc', 'command -v codex'], { timeout: 5000 })
    const path = stdout.trim().split('\n').pop()
    if (path && isExecutable(path)) return path
  } catch {
    // Not on the PATH.
  }
  return isExecutable(APP_CODEX) ? APP_CODEX : null
}

/**
 * Codex's environment: without an API key in it, it can only use your ChatGPT login, so it never
 * bills an API account by surprise.
 */
function codexEnv(path: string): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {
    ...process.env,
    PATH: [dirname(path), process.env.PATH].filter(Boolean).join(delimiter),
  }
  for (const name of ['OPENAI_API_KEY', 'CODEX_API_KEY', 'ELECTRON_RUN_AS_NODE']) delete env[name]
  return env
}

/** An empty folder for plain chat, so it never reads a project. */
let emptyDir: string | undefined
const workDir = (): string => (emptyDir ??= mkdtempSync(join(tmpdir(), 'pockagent-codex-')))

/** Asks a fresh app-server something, then lets it go. */
async function withCodex<T>(path: string, use: (codex: CodexConnection) => Promise<T>): Promise<T> {
  const codex = await openCodex(path, codexEnv(path), workDir())
  try {
    return await use(codex)
  } finally {
    codex.close()
  }
}

/** Checks Codex is signed in with ChatGPT. Returns who it's signed in as, or throws a readable error. */
export async function readAccount(path: string): Promise<{ account: string; email?: string }> {
  const read = await withCodex(path, (codex) =>
    codex.request<{ account: { type: string; email?: string | null; planType?: string } | null }>('account/read', {}),
  ).catch((error: Error) => {
    throw new Error(`Couldn’t run Codex. Try running \`codex\` in Terminal to check it works. (${error.message})`)
  })
  if (read.account?.type !== 'chatgpt') {
    throw new Error('Codex isn’t signed in with ChatGPT. Run `codex login` in Terminal, then try again.')
  }
  const plan = read.account.planType
  return {
    account: plan ? `${plan.charAt(0).toUpperCase()}${plan.slice(1)} plan` : 'ChatGPT',
    ...(read.account.email && { email: read.account.email }),
  }
}

/** The models your plan offers, from Codex's own list. */
export async function listModels(connection: Pick<CodexSetup, 'path'>): Promise<ModelInfo[]> {
  const list = await withCodex(connection.path, (codex) =>
    codex.request<{ data: Parameters<typeof codexModelInfo>[0][] }>('model/list', {}),
  )
  return list.data.map(codexModelInfo)
}

/** One of Codex's own skills (`skills/list`), as the `$` menu offers it in a Codex chat. */
export interface CodexSkill {
  name: string
  description: string
  /** Its SKILL.md. */
  path: string
}

/**
 * Codex's own skills for `folder`: yours (~/.codex/skills), the repo's, its system ones and your
 * admin's, those that are on. A skill pockagent has too goes as pockagent's.
 */
export async function listSkills(connection: Pick<CodexSetup, 'path'>, folder: string): Promise<CodexSkill[]> {
  const list = await withCodex(connection.path, (codex) =>
    codex.request<{ data: { skills: (CodexSkill & { enabled: boolean })[] }[] }>('skills/list', { cwds: [folder] }),
  )
  return list.data
    .flatMap((entry) => entry.skills)
    .filter((skill) => skill.enabled)
    .map(({ name, description, path }) => ({ name, description, path }))
}

/** A queue of Codex's notifications, read as they come, ended by `finish`. */
function queue(): { push(event: CodexEvent): void; finish(error?: Error): void; events: AsyncIterable<CodexEvent> } {
  const waiting: CodexEvent[] = []
  let wake: (() => void) | null = null
  let done = false
  let failure: Error | undefined
  return {
    push(event) {
      waiting.push(event)
      wake?.()
    },
    finish(error) {
      if (done) return
      done = true
      failure = error
      wake?.()
    },
    events: {
      async *[Symbol.asyncIterator]() {
        for (;;) {
          while (waiting.length) yield waiting.shift()!
          if (done) {
            if (failure) throw failure
            return
          }
          await new Promise<void>((resolve) => (wake = resolve))
          wake = null
        }
      },
    },
  }
}

/**
 * What plain chat turns off of Codex's own (Review 3): its commands (which read any file on the
 * Mac, even in its read-only sandbox), pictures, subagents, goals, apps, plugins, web search and
 * skills. With no approvals in plain chat, any of them would run without asking, and none shows.
 * Also its memories (14.1): once you turn them on in Codex, it adds `memories/memory_summary.md`
 * to every thread's instructions, and since 0.179 that can hold what it imported from Claude Code.
 * Plain chat sends what pockagent shows you, and pockagent's own memory (9.21) is the one it uses.
 */
const PLAIN_CHAT = {
  features: {
    shell_tool: false,
    view_image: false,
    multi_agent: false,
    goals: false,
    image_generation: false,
    apps: false,
    plugins: false,
    memories: false,
  },
  web_search: 'disabled',
  skills: { include_instructions: false },
}

/**
 * Who answers Codex's approval questions: you, on pockagent's card. Codex can send them to its own
 * reviewer instead (`auto_review`, its Guardian: a second model call that decides for you), which
 * your config.toml may ask for, and which Codex 0.180 picks by itself for some `workspace-write`
 * threads (only `on-request` ones so far; ours are `untrusted`). Saying `user` keeps Ask asking.
 * Codex 0.179 takes it too; a managed policy that forbids it still wins, with a warning.
 */
const REVIEWER = 'user'

/** Said to Codex in Plan, the chat's mode: its sandbox reads only, and this says why. */
const PLAN_NOTE =
  'You are in plan mode: explore and read as much as you need, but change nothing, since your sandbox ' +
  'is read-only. End with a concrete plan, as a numbered list of the changes you would make, and wait ' +
  'for the user to say go ahead.'

/** Codex's settings as `config/read` says them: the few pockagent looks at. */
interface CodexConfig {
  projects?: Record<string, { trust_level?: string }>
  mcp_servers?: Record<string, unknown>
}

/**
 * Where our tools are for this reply (15.12): the server `serveOurTools` started, and whether one of
 * them makes pictures (make_image), in which case Codex's own picture tool is off.
 */
export interface OurTools {
  url: string
  token: string
  makesImages?: boolean
  /** At work (15.12b), our hooks for a secret (`SECRET_HOOKS`), with Codex's trust for each, by key. */
  hooks?: Record<string, { trusted_hash: string }>
}

/**
 * Our server as Codex's config has an MCP server, for this thread only (pockagent passes it on every
 * start and resume, so it never lands in your config.toml). Codex asks nothing about its tools
 * (`approve`): pockagent asks, as it does for every model. A call waits on its card for up to an
 * hour; Codex gives up on it then.
 */
export function ourServerEntry(ours: OurTools): Record<string, unknown> {
  return {
    url: ours.url,
    http_headers: { Authorization: `Bearer ${ours.token}` },
    default_tools_approval_mode: 'approve',
    startup_timeout_sec: 10,
    tool_timeout_sec: 3600,
  }
}

/**
 * The thread's settings. Plain chat: an empty folder, a read-only sandbox, no approvals, and none of
 * Codex's tools or MCP servers. Working: the folder, its sandbox (`workspace-write`) and approvals
 * (`untrusted`); a folder you haven't trusted in Codex is started as untrusted, so its own
 * `.codex/config.toml` (MCP servers and hooks that run commands) is left out, Codex doesn't mark
 * it trusted in your config, and its AGENTS.md comes from pockagent instead. Either way, you answer
 * its approvals (`REVIEWER`), and `ours`: the tools for your chats, from pockagent's own server
 * (15.12).
 */
export function threadSettings(
  config: CodexConfig | null,
  system: string,
  work?: HarnessWork,
  web?: Pick<HarnessWeb, 'search'>,
  ours?: OurTools | null,
): Record<string, unknown> {
  const our = ours ? { [OUR_SERVER]: ourServerEntry(ours) } : {}
  if (!work) {
    const off = servers(config)
    const mcp = { ...Object.fromEntries(off), ...our }
    return {
      cwd: workDir(),
      approvalPolicy: 'never',
      approvalsReviewer: REVIEWER,
      sandbox: 'read-only',
      baseInstructions: system,
      ephemeral: true,
      config: {
        ...PLAIN_CHAT,
        // Its search on (12.22), from OpenAI's own index ('cached', Codex's default) rather than
        // live pages, which carry more risk of instructions hidden in them.
        ...(web?.search && { web_search: 'cached' }),
        ...(Object.keys(mcp).length && { mcp_servers: mcp }),
      },
    }
  }
  // A fork's code (15.11) is never trusted, not even through a folder above it you trusted.
  const trusted = !work.worktreeForeign && codexTrusts(config?.projects, work.trustFrom ?? work.folder)
  const root = repoRootOf(work.folder)
  const untrusted = [...new Set([work.folder, root ?? work.folder])].map((dir) => [dir, { trust_level: 'untrusted' }])
  const instructions = [
    system,
    trusted || work.worktreeForeign ? '' : folderInstructions(work.folder, 'AGENTS.md'),
    work.mode === 'plan' ? PLAN_NOTE : '',
    PROMPTS.codeLinks,
    worktreeNote(work),
  ].filter(Boolean)
  return {
    cwd: work.folder,
    // Plan reads only, so nothing needs asking; Full access asks nothing, and runs outside the
    // sandbox, as its own "full access" does. Only editing files (15.9's conflict fix), it works as
    // in Edits whatever the mode, asking before commands, each of which is refused (`onRequest`).
    // A side question's fork (`aside`) only reads, so nothing needs asking, and isn't saved.
    approvalPolicy: work.aside || (work.mode && !work.editsOnly) ? 'never' : 'untrusted',
    approvalsReviewer: REVIEWER,
    ...(work.aside && { ephemeral: true }),
    sandbox: work.aside
      ? 'read-only'
      : work.editsOnly
        ? 'workspace-write'
        : work.mode === 'plan'
          ? 'read-only'
          : work.mode === 'full'
            ? 'danger-full-access'
            : 'workspace-write',
    ...(instructions.length && { developerInstructions: instructions.join('\n\n') }),
    ...((!trusted || work.editsOnly || ours || work.noSubagents || work.noWeb) && {
      config: {
        ...(!trusted && { projects: Object.fromEntries(untrusted) }),
        // Only editing files (15.9 review): none of its own tools that would run unasked, nor your
        // MCP servers, nor ours. Its commands stay, for reading, each refused unless Codex knows
        // it's safe.
        ...(work.editsOnly
          ? {
              features: { multi_agent: false, goals: false, image_generation: false, apps: false, plugins: false },
              web_search: 'disabled',
              ...(servers(config).length && { mcp_servers: Object.fromEntries(servers(config)) }),
            }
          : {
              // Pictures come from ours, kept with the reply, rather than its own, which no row shows.
              // A worker (hand_off) starts no subagents of its own: one level deep.
              ...((ours?.makesImages || ours?.hooks || work.noSubagents) && {
                features: {
                  ...(ours?.makesImages && { image_generation: false }),
                  ...(ours?.hooks && { hooks: true }),
                  ...(work.noSubagents && { multi_agent: false }),
                },
              }),
              ...(ours?.hooks && { hooks: { ...SECRET_HOOKS, state: ours.hooks } }),
              ...(ours && { mcp_servers: our }),
              // A worker whose parent couldn't search doesn't either.
              ...(work.noWeb && { web_search: 'disabled' }),
            }),
      },
    }),
  }
}

/**
 * Codex's trust for our hooks (15.12b): it runs a hook given for one thread only once you trust it,
 * by its hash (`hooks.state.<key>.trusted_hash`), and says the hash of each it was given. So a
 * thread that never runs a turn (ephemeral, none of your MCP servers) is given ours, and the real
 * one trusts those hashes. Not `bypass_hook_trust`, which would run every hook you haven't trusted.
 * It starts in plain chat's empty folder, marked untrusted (15.12 review): in the folder you work
 * in, a fork's own `.codex/config.toml` would load, with its MCP servers if `config` didn't name
 * them. The keys and hashes are the same in any folder.
 */
export async function hookTrust(
  codex: Pick<CodexConnection, 'request'>,
  config: CodexConfig | null,
): Promise<Record<string, { trusted_hash: string }>> {
  const probe = await codex.request<{ thread: { id: string } }>('thread/start', {
    cwd: workDir(),
    ephemeral: true,
    approvalPolicy: 'never',
    sandbox: 'read-only',
    config: {
      projects: { [workDir()]: { trust_level: 'untrusted' } },
      features: { hooks: true, apps: false, plugins: false },
      hooks: SECRET_HOOKS,
      ...(servers(config).length && { mcp_servers: Object.fromEntries(servers(config)) }),
    },
  })
  const listed = await codex.request<{ data: { hooks: HookListed[] }[] }>('hooks/list', { threadId: probe.thread.id })
  return Object.fromEntries(
    listed.data
      .flatMap((entry) => entry.hooks)
      .filter((hook) => hook.source === 'sessionFlags')
      .map((hook) => [hook.key, { trusted_hash: hook.currentHash }]),
  )
}

/** Our hooks' trust by the Codex that gave it (its real path, and when that was written). */
const hookTrusts = new Map<string, Promise<Record<string, { trusted_hash: string }>>>()

/**
 * `hookTrust`, asked once for each Codex rather than each reply: the same hooks have the same hashes
 * until Codex changes, and a new Codex is a new file. Forgotten when it fails or doesn't hold.
 */
export function cachedHookTrust(
  path: string,
  codex: Pick<CodexConnection, 'request'>,
  config: CodexConfig | null,
): Promise<Record<string, { trusted_hash: string }>> {
  let key: string
  try {
    key = `${realpathSync(path)}:${statSync(path).mtimeMs}`
  } catch {
    return hookTrust(codex, config)
  }
  const known = hookTrusts.get(key)
  if (known) return known
  const asked = hookTrust(codex, config)
  hookTrusts.set(key, asked)
  asked.catch(() => hookTrusts.delete(key))
  return asked
}

/** The hashes didn't hold (Codex said our hooks aren't trusted): the next reply asks again. */
export const forgetHookTrust = (): void => hookTrusts.clear()

/** A hook as `hooks/list` has it. */
interface HookListed {
  key: string
  eventName: string
  source: string
  currentHash: string
  trustStatus: string
  enabled: boolean
  command?: string
}

/** Whether a thread runs both of our hooks: given, trusted and on. */
export async function hooksOn(codex: Pick<CodexConnection, 'request'>, threadId: string): Promise<boolean> {
  const listed = await codex.request<{ data: { hooks: HookListed[] }[] }>('hooks/list', { threadId })
  const ours = listed.data
    .flatMap((entry) => entry.hooks)
    .filter(
      (hook) =>
        hook.source === 'sessionFlags' &&
        hook.command === SECRET_HOOK_COMMAND &&
        hook.trustStatus === 'trusted' &&
        hook.enabled,
    )
  return ['preToolUse', 'postToolUse'].every((event) => ours.some((hook) => hook.eventName === event))
}

/** Every MCP server in your Codex config, turned off. */
function servers(config: CodexConfig | null): [string, { enabled: false }][] {
  return Object.keys(config?.mcp_servers ?? {}).map((name) => [name, { enabled: false }])
}

/**
 * Codex asking something pockagent doesn't ask you (yet): each request's own way of saying no, so
 * Codex carries on without it. One it doesn't know gets an error.
 */
export function refusal(method: string): unknown {
  switch (method) {
    case 'item/commandExecution/requestApproval':
    case 'item/fileChange/requestApproval':
      return { decision: 'decline' }
    case 'item/permissions/requestApproval':
      return { permissions: {}, scope: 'turn' }
    case 'mcpServer/elicitation/request':
      return { action: 'decline', content: null, _meta: null }
    case 'item/tool/requestUserInput':
      return { answers: {} }
    case 'applyPatchApproval':
    case 'execCommandApproval':
      return { decision: { denied: { rejection: 'The user can’t be asked this here.' } } }
    default:
      throw new Error(`pockagent can’t answer ${method}.`)
  }
}

/** The files a file change touches: each change's, and where a rename moves one to (`move_path`). */
export function filesChanged(item: { [field: string]: unknown }): string[] {
  const changes = (item.changes as { path: string; kind?: { move_path?: string | null } }[] | undefined) ?? []
  return changes.flatMap((c) => [c.path, ...(c.kind?.move_path ? [c.kind.move_path] : [])])
}

/**
 * Whether a file change goes without its card, edits being allowed (Edits in Settings → Tools; Codex
 * has no setting of its own pockagent reads): every file it touches is one the folder lets go.
 */
export const changeGoes = (files: string[], folder: string): boolean =>
  files.length > 0 && files.every((path) => editableIn(folder, path))

export function codexModel(connection: CodexSetup, modelId: string): LanguageModelV4 {
  const runCodex: RunCodex = ({ system, content, effort, abortSignal, work, web, review }) => {
    const out = queue()
    const denied = new Set<string>()
    const signal = abortSignal ?? new AbortController().signal
    void (async () => {
      // At work, a secret you give it (15.12b) and the check that keeps it (secret-gate.ts), as
      // Claude Code has them. Not in a reply that only edits files (15.9), which takes none of ours.
      const secrets = work && !work.editsOnly ? new ReplySecrets() : null
      let interrupt = (why: string): void => void why
      const gate =
        secrets &&
        new CodexSecretGate(secrets, {
          approve: work!.approve,
          stop: (why) => interrupt(why),
          denied,
          folder: work!.folder,
          ...(work!.worktreeForeign && { foreign: true }),
        })
      const tools = work
        ? work.editsOnly
          ? []
          : [...(work.tools ?? []), requestSecretTool(secrets!)]
        : (web?.tools ?? [])
      let ask: OurAsk = async () => ({ allow: false, message: 'Not yet.' })
      // Our tools' server (15.12), while the reply lasts: first, as Codex's hooks need its address.
      const server = signal.aborted
        ? null
        : await serveOurTools(tools, {
            signal,
            ask: (call, stopped) => ask(call, stopped),
            ...((work ?? web)?.reply && { reply: (work ?? web)!.reply! }),
            ...(gate && { hook: (input: unknown, stopped: AbortSignal) => gate.hook(input, stopped) }),
          })
      const ends = (): void => {
        server?.close()
        gate?.close()
      }
      // A worktree's port and chat (15.1b) reach the commands it runs through its environment, and
      // our hook's address and token reach its hooks (commands see them too: secret-gate.ts).
      const codex = await openCodex(
        connection.path,
        {
          ...codexEnv(connection.path),
          ...work?.env,
          ...(server?.hook && { POCKAGENT_HOOK_URL: server.hook.url, POCKAGENT_HOOK_TOKEN: server.hook.token }),
        },
        work?.folder ?? workDir(),
      ).catch((error: Error) => {
        ends()
        throw error
      })
      let turn: { threadId: string; turnId: string } | null = null
      /** The reply's thread, once started: a subagent's notifications name another. */
      let thread: string | null = null
      const stop = (): void => {
        if (turn) void codex.request('turn/interrupt', turn).catch(() => {})
        setTimeout(() => codex.close(), 1000).unref()
      }
      signal.addEventListener('abort', stop, { once: true })
      signal.addEventListener('abort', ends, { once: true })
      // Something got past the secret's check: the reply stops, saying why in the log.
      interrupt = (why) => {
        log.warn(`Stopped a Codex reply holding a secret: ${why}`)
        stop()
      }
      codex.onClose((why) => {
        ends()
        out.finish(why)
      })
      // Whether the reply has read outside text (a search, another chat), as its notifications say,
      // which come before the agent loop has shown it: one of ours that asks after it then asks.
      let outside = false
      // What it's about to edit, by item, for the card and the copy outside git (9.16).
      const items = new Map<string, { type: string; [field: string]: unknown }>()
      // What you typed after /code-review, which goes once the review is done.
      let followUp = review?.followUp || null
      // What you send while it works goes into the running turn (`turn/steer`), once it has one.
      let ended = false
      const sendSteers = (): void => {
        if (!turn || ended || !work?.steers) return
        const text = work.steers.take()
        if (!text) return
        const into = turn
        void codex
          .request('turn/steer', {
            threadId: into.threadId,
            expectedTurnId: into.turnId,
            input: [{ type: 'text', text, text_elements: [] }],
          })
          .then(
            () => work.steers!.delivered(text),
            () => work.steers!.giveBack(text),
          )
      }
      const stopSteers = work?.steers?.subscribe(sendSteers)
      codex.onNotification((method, params) => {
        gate?.notification(method, params)
        const item = (params as { item?: { id: string; type: string } }).item
        if (method === 'item/started' && item) items.set(item.id, item)
        if (method === 'item/completed' && item) {
          const call = codexItemCall(item, work?.folder ?? '')
          if (call && readsOutside(call.toolName, call.input)) outside = true
        }
        // Our server not reached: it works without our tools, which the log says (not Codex's words).
        const status = params as { name?: string; status?: string }
        if (method === 'mcpServer/startupStatus/updated' && status.name === OUR_SERVER && status.status === 'failed')
          log.warn('Codex couldn’t reach pockagent’s tools for this reply.')
        // A subagent's (Codex's multi_agent) come here too, by its own thread (15.12 review): its
        // calls show and ask as the reply's, but its words, its count, its errors and its turn's end
        // aren't the reply's, which went on after it, so only its calls go on.
        const from = (params as { threadId?: unknown }).threadId
        if (thread && typeof from === 'string' && from !== thread) {
          const call = (method === 'item/started' || method === 'item/completed') && item
          if (call && codexItemCall(call, work?.folder ?? '')) out.push({ method, params })
          return
        }
        // A review done, with what you typed after /code-review still to go: it goes as the next
        // turn of the same reply, rather than the reply ending here.
        // A review that failed or was stopped ends the reply with its error, as any turn does.
        if (
          method === 'turn/completed' &&
          followUp &&
          (params as { turn?: { status?: string } }).turn?.status !== 'completed'
        )
          followUp = null
        if (method === 'turn/completed' && followUp && !signal.aborted) {
          const text = followUp
          followUp = null
          void codex
            .request<{ turn: { id: string } }>('turn/start', {
              threadId: thread,
              input: [{ type: 'text', text, text_elements: [] }],
              ...(effort && { effort }),
            })
            .then(
              (begun) => (turn = { threadId: thread!, turnId: begun.turn.id }),
              (error: Error) => {
                ends()
                out.finish(error)
                codex.close()
              },
            )
          return
        }
        out.push({ method, params })
        if (method === 'turn/completed') {
          ended = true
          stopSteers?.()
          ends()
          out.finish()
          codex.close()
        }
      })
      // A no goes back as `decline`, which tells the model only that you refused. Why you did
      // follows as a message slipped into the turn (`turn/steer`), which it reads before going on.
      const refused = (p: { itemId: string; threadId: string; turnId: string }, what: string, reason?: string) => {
        denied.add(p.itemId)
        if (!reason) return { decision: 'decline' }
        setTimeout(() => {
          const said = `(The user said no to: ${what}. Why: ${reason})`
          void codex
            .request('turn/steer', {
              threadId: p.threadId,
              expectedTurnId: p.turnId,
              input: [{ type: 'text', text: said, text_elements: [] }],
            })
            .catch(() => {})
        })
        return { decision: 'decline' }
      }
      // What the chat's mode lets go without its card, as the mode is now: picked since it started,
      // Full access lets the rest of its asks go (its sandbox stays as the reply started it), and
      // Edits its file changes in the folder.
      const lets = (files: string[] | null) => async (): Promise<'edits' | 'full' | undefined> => {
        const now = (await work!.now?.().catch(() => undefined)) ?? work!
        if (now.mode === 'full') return 'full'
        return files && now.edits === 'allow' && changeGoes(files, work!.folder) ? 'edits' : undefined
      }
      codex.onRequest(async (method, params) => {
        const p = params as {
          itemId: string
          threadId: string
          turnId: string
          command?: string | null
          reason?: string | null
        }
        // A call you allowed on a secret's card (15.12b): Codex asks too, and it's answered.
        if (gate?.answered(p.itemId) && method.endsWith('/requestApproval')) return { decision: 'accept' }
        if (work && method === 'item/commandExecution/requestApproval') {
          const command = unwrapCommand(p.command ?? '')
          const scope = claudeToolScope('Bash', { command })
          const { summary } = codexItemCall({ type: 'commandExecution', command }, work.folder)!
          // Only editing files (15.9): no command runs, without a card, as Claude Code's are refused.
          if (work.editsOnly) return refused(p, summary, EDITS_ONLY_REFUSED)
          // Why it asks, when it says: it wants the network, or to run outside its sandbox.
          const input = { command, ...(p.reason && { why: p.reason }) }
          const allowed = await lets(null)()
          const answer = await work.approve(
            {
              toolCallId: p.itemId,
              toolName: 'shell',
              input,
              summary,
              ...(scope && { scope }),
              ...(allowed && { allowed }),
              ...(work.now && { lets: lets(null) }),
            },
            signal,
          )
          return answer.allow ? { decision: 'accept' } : refused(p, summary, answer.reason)
        }
        // Its questions (request_user_input) on a card of their own, answered with what you pick.
        // A no, or a stopped reply, goes back as no answers, as it takes a skipped question.
        if (work && method === 'item/tool/requestUserInput') {
          const input = { questions: (params as { questions?: unknown }).questions }
          const questions = questionsOf('request_user_input', input)
          if (!questions) return refusal(method)
          const answer = await work.approve(
            {
              toolCallId: p.itemId,
              toolName: 'request_user_input',
              input,
              summary: `Ask you: ${questions[0]!.question}`,
            },
            signal,
          )
          if (!answer.allow) denied.add(p.itemId)
          return answer.allow && answer.answers ? codexAnswers(answer.answers) : refusal(method)
        }
        if (work && method === 'item/fileChange/requestApproval') {
          const item = items.get(p.itemId) ?? { type: 'fileChange', changes: [] }
          const call = codexItemCall(item, work.folder)!
          // Only editing files (15.9): the files in conflict, and no other.
          // Not knowing which files (asked before the item started) is refused too.
          if (work.editsOnly) {
            const files = filesChanged(item)
            const others = !files.length || files.some((f) => !editsOnlyAllows(work.editsOnly!.files, work.folder, f))
            return others ? refused(p, call.summary, EDITS_ONLY_OTHER_FILE) : { decision: 'accept' }
          }
          const input = { ...call.input, ...(p.reason && { why: p.reason }) }
          const touched = filesChanged(item)
          const allowed = await lets(touched)()
          const answer = await work.approve(
            {
              toolCallId: p.itemId,
              toolName: 'apply_patch',
              input,
              summary: call.summary,
              ...(allowed && { allowed }),
              ...(work.now && { lets: lets(touched) }),
            },
            signal,
          )
          if (!answer.allow) return refused(p, call.summary, answer.reason)
          // Outside git, a copy of each file first (9.16).
          for (const path of touched) {
            await work.beforeEdit?.(path).catch(() => {})
          }
          return { decision: 'accept' }
        }
        return refusal(method)
      })
      // Ours, as Claude Code's are asked about (its canUseTool): those that never ask go; the rest by
      // the chat's mode, asking after outside text; a no goes back with why, and keeps its no. One
      // that names a secret you gave asks whatever the mode, and asking for one asks you for it.
      ask = async ({ tool, input, callId }, stopped) => {
        const secret = tool.name === REQUEST_SECRET_TOOL
        const refused = secret ? gate?.refuses() : null
        if (refused) return { allow: false, message: refused }
        const readsSecret = !secret && !!secrets?.mustAsk(input)
        const how = await howOursAsk(tool, input)
        if (how.goes && !readsSecret) return { allow: true }
        const lets = async (): Promise<'full' | undefined> => {
          const full = work
            ? ((await work.now?.().catch(() => undefined)) ?? work).mode === 'full'
            : ((await web!.now?.().catch(() => undefined)) ?? !!web!.full)
          return full ? 'full' : undefined
        }
        // Asking for a secret is a question only you can answer: never let go by the mode.
        const always = how.always || readsSecret || alwaysAsks(tool.name)
        const allowed = always ? undefined : ((await lets()) ?? (how.quiet ? ('no-ask' as const) : undefined))
        const asks = () =>
          (work ?? web!).approve(
            {
              toolCallId: callId,
              toolName: tool.name,
              input,
              ...(allowed && { allowed }),
              ...((work?.now ?? web?.now) && !always && { lets }),
              ...(how.always && { asksEachTime: true }),
              ...(readsSecret && { readsSecret }),
              ...(how.summary && { summary: how.summary }),
              ...(outside && { outsideRead: true }),
            },
            stopped,
          )
        // One that names a secret is checked as a command that does, and its file is there for it.
        const answer = readsSecret && gate ? await gate.ours(callId, input, asks) : await asks()
        if (typeof answer === 'string') return { allow: false, message: answer }
        // Your secret goes into a file, and the call goes on with the file's path, never the secret.
        if (answer.allow && secret) {
          const given = secretAnswer(input, answer.answers?.[SECRET_ANSWER]?.[0], secrets!)
          if ('input' in given) return { allow: true, input: given.input }
          denied.add(callId)
          return { allow: false, message: given.refused }
        }
        // A secret's file came while it waited on a card that didn't say so: it asks again, saying so.
        if (answer.allow && !readsSecret && !secret && secrets?.mustAsk(input))
          return ask({ tool, input, callId }, stopped)
        if (answer.allow) return { allow: true }
        // Codex gave up on it (an hour unanswered) or the reply stopped: that's not your no.
        if (stopped.aborted) return { allow: false, message: 'Stopped before anyone answered.' }
        denied.add(callId)
        return {
          allow: false,
          message: answer.reason ? `The user said no, and why: ${answer.reason}` : 'The user said no.',
        }
      }
      try {
        if (signal.aborted) throw new Error('Stopped.')
        const config = await codex
          .request<{ config: CodexConfig }>('config/read', { cwd: work?.folder ?? workDir() })
          .then(
            (read) => read.config,
            () => null,
          )
        const ours = server && {
          url: server.url,
          token: server.token,
          makesImages: tools.some((tool) => tool.name === MAKE_IMAGE_TOOL),
          // Our hooks, trusted by the hash Codex gives them, so none of yours it doesn't trust runs.
          ...(gate && { hooks: await cachedHookTrust(connection.path, codex, config).catch(() => ({})) }),
        }
        const settings = threadSettings(config, system, work, web, ours)
        // A side question (`aside`) goes to a fork of the thread, which the thread never hears of.
        // Codex 0.179 refuses an ephemeral fork that sends back the history: we don't read it.
        const started = work?.sessionId
          ? await codex.request<{ thread: { id: string } }>(work.aside ? 'thread/fork' : 'thread/resume', {
              threadId: work.sessionId,
              model: modelId,
              ...settings,
              ...(work.aside && { excludeTurns: true }),
            })
          : await codex.request<{ thread: { id: string } }>('thread/start', { model: modelId, ...settings })
        work?.onSession(started.thread.id)
        thread = started.thread.id
        // Without our hooks running, the secret's check can't work: it refuses to keep one.
        if (gate) gate.trusted = await hooksOn(codex, started.thread.id).catch(() => false)
        if (gate && !gate.trusted) forgetHookTrust()
        // /code-review: Codex's own review, a turn in review mode, of the changes not committed yet
        // or the branch's since it left its pull request's base or the default branch
        // (core/folders/review-diff.ts).
        const base = review ? await work!.reviewBase?.().catch(() => null) : null
        const target = review ? await reviewTarget(work!.folder, base).catch(() => null) : null
        const begun = review
          ? await codex.request<{ turn: { id: string } }>('review/start', {
              threadId: started.thread.id,
              target:
                target?.type === 'branch'
                  ? { type: 'baseBranch', branch: target.base }
                  : { type: 'uncommittedChanges' },
            })
          : await codex.request<{ turn: { id: string } }>('turn/start', {
              threadId: started.thread.id,
              input: content,
              ...(effort && { effort }),
            })
        turn = { threadId: started.thread.id, turnId: begun.turn.id }
        if (signal.aborted) stop()
        // Sent before the turn had begun.
        sendSteers()
      } catch (error) {
        // It didn't get as far as a turn (a thread it couldn't resume, say): nothing more comes.
        stopSteers?.()
        ends()
        codex.close()
        throw error
      }
    })().catch((error: Error) => out.finish(error))
    return { events: out.events, denied }
  }
  return new CodexModel(modelId, runCodex)
}
