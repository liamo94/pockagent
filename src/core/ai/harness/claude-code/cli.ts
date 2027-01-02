import { HAND_OFF_TOOLS } from '@shared/hand-offs'
import { execFile, spawn } from 'node:child_process'
import { accessSync, constants, mkdtempSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { promisify } from 'node:util'
import {
  createSdkMcpServer,
  query,
  tool as sdkTool,
  type CanUseTool,
  type EffortLevel,
  type McpServerConfig,
  type Options,
  type Query,
  type SDKMessage,
  type SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk'
import type { LanguageModelV4 } from '@ai-sdk/provider'
import { z } from 'zod'
import type { ModelInfo } from '@shared/types'
import { SignedOut, type SigningIn } from '../../models/definition'
import { claudeAnswers } from '@shared/questions'
import { REQUEST_SECRET_TOOL, SECRET_ANSWER } from '@shared/secret-request'
import { PROMPTS } from '../../prompts'
import { claudeTrusts, folderInstructions } from '../trust'
import {
  editableIn,
  editsOnlyAllows,
  EDITS_ONLY_OTHER_FILE,
  EDITS_ONLY_REFUSED,
  OUR_SERVER,
  ourTool,
  worktreeNote,
  type BackgroundCommand,
  type HarnessWeb,
  type HarnessWork,
} from '../work'
import { alwaysAsks } from '../../tools/approval'
import { ReplySecrets, requestSecretTool, secretAnswer } from '../../tools/request-secret'
import type { Tool } from '../../tools/tool'
import { howOursAsk } from '../our-server'
import type { HarnessCommand } from '@shared/types'
import { ClaudeCodeModel, SHOW_THINKING, THINKING_OFF, thinkingOf, type RunClaude } from './model'

/** How to reach Claude Code: saved in state.json once you connect. */
export interface ClaudeCodeConnection {
  path: string
  /** e.g. "Pro plan", shown in Settings. */
  account: string
  /** Who it's signed in as, when Claude Code says: two logins on one account are refused (8.16b). */
  email?: string
  /**
   * Its config folder, for a second login (8.16b): `CLAUDE_CONFIG_DIR`, like `~/.claude-work`.
   * Claude Code keeps one login per config folder. Missing means Claude Code's own, `~/.claude`.
   */
  folder?: string
}

const run = promisify(execFile)

/**
 * Chat through Claude Code, the official CLI you've installed and signed in to. pockagent never
 * sees your Claude login: it runs `claude` and Claude Code signs in on its own, so usage counts
 * against your Claude plan. Plain chat has its tools off; working in a folder (9.12) has them on.
 */

/** Where the installers put `claude`. Apps opened from Finder don't get your shell's PATH. */
const KNOWN_PATHS = [
  join(homedir(), '.local/bin/claude'), // native installer
  join(homedir(), '.claude/local/claude'), // older local installs
  '/opt/homebrew/bin/claude', // Homebrew
  '/usr/local/bin/claude',
]

const isExecutable = (path: string): boolean => {
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

export async function findClaude(): Promise<string | null> {
  const known = KNOWN_PATHS.find(isExecutable)
  if (known) return known
  // Installed some other way (npm, nvm…): ask your login shell where it is.
  try {
    const shell = process.env.SHELL || '/bin/zsh'
    const { stdout } = await run(shell, ['-ilc', 'command -v claude'], { timeout: 5000 })
    const path = stdout.trim().split('\n').pop()
    if (path && isExecutable(path)) return path
  } catch {
    // Not found.
  }
  return null
}

/**
 * The environment for `claude`. Without an API key in it, Claude Code can only use your
 * subscription login, so it never bills an API account by surprise.
 */
export function claudeEnv(path: string, folder?: string): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {
    ...process.env,
    // npm installs of claude need the `node` that sits next to them.
    PATH: [dirname(path), process.env.PATH].filter(Boolean).join(delimiter),
    CLAUDE_AGENT_SDK_CLIENT_APP: 'pockagent',
    // Which login: its sign-in is kept in the keychain under a name made from this folder.
    ...(folder ? { CLAUDE_CONFIG_DIR: folder } : {}),
  }
  for (const name of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDECODE', 'ELECTRON_RUN_AS_NODE']) {
    delete env[name]
  }
  // Started from a terminal inside Claude Code (`pnpm dev`), these describe that session: its
  // entrypoint, ID and messaging socket. `claude` would count itself part of it (12.6).
  for (const name of Object.keys(env)) {
    if (/^CLAUDE_CODE_(ENTRYPOINT|SESSION_|CHILD_SESSION|MESSAGING_|EXECPATH)|^CLAUDE_(PID|EFFORT)$/.test(name)) {
      delete env[name]
    }
  }
  return env
}

interface AuthStatus {
  loggedIn?: boolean
  authMethod?: string
  subscriptionType?: string
  email?: string
}

/** Who a login is signed in as. */
export interface ClaudeAccount {
  /** e.g. "Pro plan". */
  account: string
  email?: string
}

/**
 * Checks Claude Code is signed in with a Claude plan, in `folder` when given. Returns who it's
 * signed in as, or throws a readable error.
 */
export async function readAccount(path: string, folder?: string): Promise<ClaudeAccount> {
  let output: string
  try {
    output = (await run(path, ['auth', 'status', '--json'], { env: claudeEnv(path, folder), timeout: 20_000 })).stdout
  } catch (error) {
    // It exits non-zero when signed out but still prints the status.
    output = (error as { stdout?: string }).stdout ?? ''
    if (!output) {
      throw new Error('Couldn’t run Claude Code. Try running `claude` in Terminal to check it works.', { cause: error })
    }
  }
  let status: AuthStatus
  try {
    status = JSON.parse(output) as AuthStatus
  } catch (error) {
    throw new Error('This version of Claude Code is too old. Update it, then try again.', { cause: error })
  }
  if (!status.loggedIn) {
    throw new SignedOut(
      folder
        ? `Claude Code isn’t signed in there. Run \`CLAUDE_CONFIG_DIR=${folder} claude\` in Terminal and sign in, then try again.`
        : 'Claude Code isn’t signed in. Run `claude` in Terminal and sign in, then try again.',
    )
  }
  if (status.authMethod !== 'claude.ai') {
    throw new Error(
      'Claude Code is signed in with an API key, not a Claude plan. Add that key as an Anthropic key instead.',
    )
  }
  const plan = status.subscriptionType
  return {
    account: plan ? `${plan.charAt(0).toUpperCase()}${plan.slice(1)} plan` : 'Claude plan',
    ...(status.email ? { email: status.email } : {}),
  }
}

/**
 * Signs Claude Code in to `folder` (8.16b): `claude auth login`, which opens your browser to sign
 * in to Claude and waits there for it to say you have. pockagent never sees the login: Claude Code
 * keeps it in the keychain. `onUrl` gets the sign-in page's address, for when the browser didn't
 * open. Gives up after ten minutes.
 */
export function signIn(path: string, folder: string, onUrl: (url: string) => void): SigningIn {
  const child = spawn(path, ['auth', 'login', '--claudeai'], {
    env: claudeEnv(path, folder),
    // Its stdin stays open: Claude Code stops waiting for the browser when it closes.
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  let output = ''
  let errors = ''
  // Why it ended early: you stopped it, or it waited too long for the browser.
  let ended: 'stopped' | 'timed out' | null = null
  let told: string | null = null
  child.stdout.on('data', (chunk: Buffer) => {
    output += chunk.toString()
    // Again only if it changed: the address can arrive split across two chunks.
    const url = signInUrl(output)
    if (url && url !== told) onUrl((told = url))
  })
  child.stderr.on('data', (chunk: Buffer) => (errors += chunk.toString()))
  const end = (why: NonNullable<typeof ended>): void => {
    ended ??= why
    child.kill()
  }
  const timer = setTimeout(() => end('timed out'), 10 * 60_000)
  const stop = (): void => end('stopped')
  const done = new Promise<void>((resolve, reject) => {
    child.on('error', (error) =>
      reject(
        new Error('Couldn’t run Claude Code. Try running `claude` in Terminal to check it works.', { cause: error }),
      ),
    )
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0) return resolve()
      if (ended === 'stopped') return reject(new Error('Signing in was stopped.'))
      if (ended === 'timed out')
        return reject(new Error('Signing in took more than ten minutes, so it stopped. Try again.'))
      const reason = /Login failed: (.+)/.exec(errors)?.[1]?.trim()
      reject(new Error(reason ? `Claude Code couldn’t sign in: ${reason}` : 'Claude Code couldn’t sign in.'))
    })
  })
  return { done, stop }
}

/**
 * The sign-in page in what `claude auth login` printed: "If the browser didn't open, visit: …".
 * It may come wrapped as a terminal link, so escapes are taken out first.
 */
export function signInUrl(output: string): string | null {
  // eslint-disable-next-line no-control-regex
  const plain = output.replace(/\x1b\]8;[^\x07\x1b]*(?:\x07|\x1b\\)/g, '').replace(/\x1b\[[0-9;]*m/g, '')
  return /visit: (https:\/\/\S+)/.exec(plain)?.[1] ?? null
}

/** An empty folder for Claude Code to run in, so it never reads or picks up a project. */
let workDir: string | undefined
const emptyDir = (): string => (workDir ??= mkdtempSync(join(tmpdir(), 'pockagent-claude-')))

/** Plain chat: no tools, MCP servers, skills, settings files or saved sessions. */
function chatOptions({ path, folder }: Pick<ClaudeCodeConnection, 'path' | 'folder'>): Options {
  return {
    pathToClaudeCodeExecutable: path,
    cwd: emptyDir(),
    env: claudeEnv(path, folder),
    tools: [],
    mcpServers: {},
    strictMcpConfig: true,
    settingSources: [],
    skills: [],
    persistSession: false,
    maxTurns: 1,
  }
}

/**
 * Which session a run carries on: the chat's, by `resume`. A side question (`aside`) goes to a fork
 * of it that's saved nowhere, so the session it came from is left as it was.
 */
export const sessionOptions = (
  work: Pick<HarnessWork, 'sessionId' | 'aside'>,
): Pick<Options, 'persistSession' | 'resume' | 'forkSession'> => ({
  persistSession: !work.aside,
  ...(work.sessionId && { resume: work.sessionId, ...(work.aside && { forkSession: true }) }),
})

/**
 * Working in a folder (9.12): Claude Code's own tools, in the chat's folder, set up as when you run
 * `claude` there (your settings, the folder's CLAUDE.md, skills and permissions), its session kept
 * to carry on next time. A call its permissions would ask about asks on pockagent's card instead
 * (`canUseTool`). MCP servers are only those given, as pockagent's folder answers have them (9.24).
 *
 * The folder's own settings (`.claude/settings.json`: hooks that run commands, permissions that let
 * tools run without asking) only when you trusted the folder in Claude Code, as the terminal asks
 * first. Otherwise it works with your settings alone, and its CLAUDE.md comes from pockagent.
 */
function workOptions(
  work: HarnessWork,
  trusted: boolean,
  canUseTool: CanUseTool,
  system: string,
  ours: McpServerConfig | null,
  secrets: ReplySecrets,
  callIds?: CallIds,
): Partial<Options> {
  const append = [
    system,
    trusted || work.worktreeForeign ? '' : folderInstructions(work.folder, 'CLAUDE.md'),
    WORK_NOTE,
    PROMPTS.codeLinks,
    worktreeNote(work),
  ]
    .filter(Boolean)
    .join('\n\n')
  return {
    cwd: work.folder,
    tools: { type: 'preset', preset: 'claude_code' },
    // A worker (hand_off) starts no subagents of its own: one level deep, inside the caps.
    disallowedTools: [
      ...OUTLIVES_REPLY,
      ...(work.noSubagents ? HAND_OFF_TOOLS : []),
      ...(work.noWeb ? ['WebSearch', 'WebFetch'] : []),
    ],
    // A line on what each subagent is doing, every half minute or so while its conversation
    // changes: a fork of the subagent on its own model, from its prompt cache.
    agentProgressSummaries: true,
    skills: 'all',
    // No limit on its turns: it carries on until the task is done, or you stop it.
    maxTurns: undefined,
    settingSources: trusted ? ['user', 'project', 'local'] : ['user'],
    // Rendered fresh for every run (`snapshot: false`). Claude Code otherwise keeps a session's
    // first system prompt and sends it on every resume and side question, so a changed system
    // prompt, persona, memory or worktree note would never reach it. Its own part stays the same
    // from run to run (git status, the folder and the date go in messages), so the prompt cache is
    // only lost when what we append changes, as in a chat on your keys. What a session started
    // with beyond that is kept with it and sent again (`preface`, toWorkInput).
    systemPrompt: { type: 'preset', preset: 'claude_code', ...(append && { append }), snapshot: false },
    mcpServers: { ...(work.mcpServers as Record<string, McpServerConfig>), ...(ours && { [OUR_SERVER]: ours }) },
    strictMcpConfig: true,
    ...sessionOptions(work),
    // Plan mode reads and plans, then asks to go ahead (ExitPlanMode, on its own card).
    permissionMode: work.mode === 'plan' ? 'plan' : 'default',
    canUseTool,
    hooks: {
      PreToolUse: [
        // Each of our calls' ID, which our server's handler isn't told: hand_off's row is the call.
        ...(callIds
          ? [
              {
                hooks: [
                  async (input: unknown) => {
                    const { tool_name, tool_input, tool_use_id } = input as {
                      tool_name: string
                      tool_input: unknown
                      tool_use_id?: string
                    }
                    const own = ourTool(tool_name)
                    if (own && tool_use_id) callIds.note(own, tool_input, tool_use_id)
                    return {}
                  },
                ],
              },
            ]
          : []),
        // Only editing files (15.9's conflict fix): the rest is refused here, as a hook's no beats
        // any rule of yours that would let it go.
        ...(work.editsOnly ? [{ hooks: [async (input: unknown) => editsOnlyHook(input, work.editsOnly!.files)] }] : []),
        // A fork's code (15.11): anything but reading asks, even what your own rules let go.
        ...(work.worktreeForeign ? [{ hooks: [async (input: unknown) => forkAsksHook(input)] }] : []),
        // A call that could read a secret you gave asks, even one your own rules let go, which
        // never reaches canUseTool otherwise; and so does asking for one.
        {
          hooks: [
            async (input) => {
              const { tool_name, tool_input } = input as { tool_name: string; tool_input: unknown }
              const background = runsInBackground(tool_name, tool_input)
              // A side question's answer ends with its turn, which would stop it. Refused here
              // rather than only asked in its system prompt, which a model can overlook.
              if (background && work.aside) {
                return {
                  hookSpecificOutput: {
                    hookEventName: 'PreToolUse' as const,
                    permissionDecision: 'deny' as const,
                    permissionDecisionReason: ASIDE_BACKGROUND_REFUSED,
                  },
                }
              }
              // A command left running could read a secret's file later, unasked: none beside a
              // secret, and a reply that ran one can't ask for a secret (canUseTool).
              if (background) {
                if (secrets.held()) {
                  return {
                    hookSpecificOutput: {
                      hookEventName: 'PreToolUse' as const,
                      permissionDecision: 'deny' as const,
                      permissionDecisionReason: BACKGROUND_REFUSED,
                    },
                  }
                }
                secrets.noteBackground()
              }
              if (ourTool(tool_name) !== REQUEST_SECRET_TOOL && !secrets.mustAsk(tool_input)) return {}
              return {
                hookSpecificOutput: {
                  hookEventName: 'PreToolUse' as const,
                  permissionDecision: 'ask' as const,
                  permissionDecisionReason: 'It could read a secret the user gave.',
                },
              }
            },
          ],
        },
        // Before its edit tools write a file, pockagent keeps a copy, outside git (9.16).
        ...(work.beforeEdit
          ? [
              {
                matcher: EDIT_TOOLS.join('|'),
                hooks: [
                  async (input: unknown) => {
                    const tool = (input as { tool_input?: { file_path?: string; notebook_path?: string } }).tool_input
                    const path = tool?.file_path ?? tool?.notebook_path
                    if (path) await work.beforeEdit!(path).catch(() => {})
                    return {}
                  },
                ],
              },
            ]
          : []),
      ],
      // A secret's file goes as soon as the call that reads it ends, however it ends.
      PostToolUse: [{ hooks: [hideAfter(secrets)] }],
      PostToolUseFailure: [{ hooks: [hideAfter(secrets)] }],
    },
  }
}

/** Besides its edit tools, those a reply that only edits files (HarnessWork's `editsOnly`) may use. */
const READ_TOOLS = ['Read', 'Glob', 'Grep', 'LS', 'TodoWrite', 'ToolSearch']

/** Tools that only read, which a fork's code (15.11) may use without asking. */
const ONLY_READS = new Set(['Read', 'Glob', 'Grep', 'LS', 'NotebookRead', 'TodoWrite'])

/**
 * In a fork's code (15.11), any call but reading asks on its card: your own allow rules in Claude
 * Code (`Bash(npm test:*)`) were written for your code, and a call they let go never reaches
 * canUseTool, so the fork's scripts would run unasked (end-of-phase review of Phase 15). A hook's
 * "ask" beats a rule's allow.
 */
export function forkAsksHook(input: unknown): object {
  const { tool_name: name } = input as { tool_name: string }
  if (ONLY_READS.has(name)) return {}
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse' as const,
      permissionDecision: 'ask' as const,
      permissionDecisionReason: 'A fork’s code: pockagent asks before anything but reading.',
    },
  }
}

/**
 * Refuses a tool other than reading files and editing `files`, for a reply that only edits them
 * (15.9). Any other file is refused too, gitignored ones included (15.9 review: `.env`, or a
 * `node_modules/.bin` script a later command would run).
 */
export function editsOnlyHook(input: unknown, files: string[]): object {
  const { tool_name, tool_input, cwd } = input as {
    tool_name: string
    tool_input?: { file_path?: unknown; notebook_path?: unknown }
    cwd?: string
  }
  if (READ_TOOLS.includes(tool_name)) return {}
  const path = tool_input?.file_path ?? tool_input?.notebook_path
  if (EDIT_TOOLS.includes(tool_name) && typeof path === 'string' && editsOnlyAllows(files, cwd ?? '/', path)) return {}
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse' as const,
      permissionDecision: 'deny' as const,
      permissionDecisionReason: EDIT_TOOLS.includes(tool_name) ? EDITS_ONLY_OTHER_FILE : EDITS_ONLY_REFUSED,
    },
  }
}

/** Said to it of a command it tries to run in the background while it has a secret. */
const BACKGROUND_REFUSED =
  'While a secret the user gave is in this reply, commands and subagents can’t run in the background: run it ' +
  'in the foreground (run_in_background: false).'

/**
 * Whether a call runs in the background: a command that asks to, or a subagent that doesn't ask
 * not to, since Claude Code runs them in the background by default (2.1.352: "Agents run in the
 * background by default").
 */
export function runsInBackground(tool: string, input: unknown): boolean {
  const asked = (input as { run_in_background?: unknown } | null)?.run_in_background
  return tool === 'Agent' || tool === 'Task' ? asked !== false : !!asked
}

/** Said to it of a command or subagent it runs in the background on a side question. */
const ASIDE_BACKGROUND_REFUSED =
  'This is a side question, whose answer ends with your turn, which would stop anything running in the ' +
  'background: run it in the foreground (run_in_background: false).'

/** Said to it of a secret it asks for after running a command in the background. */
const SECRET_AFTER_BACKGROUND =
  'A command you ran in the background in this reply could read the secret while a command uses it, so it ' +
  'can’t be asked for now. Tell the user, and ask for it in a new reply without running commands in the background.'

/** A hook that removes the files of a secret a call read, once it's over. */
const hideAfter =
  (secrets: ReplySecrets) =>
  async (input: unknown): Promise<Record<string, never>> => {
    await secrets.hide((input as { tool_use_id: string }).tool_use_id)
    return {}
  }

/**
 * Its tools that need the session to outlive the reply, which it doesn't here: pockagent closes it
 * when the reply ends. A wake-up or a cron job would never fire, a monitor would watch nothing, and
 * a worktree it entered would be left behind with the chat still pointing at the folder. Each would
 * also reach the card as "Use CronCreate", which says nothing you can judge.
 */
export const OUTLIVES_REPLY = [
  'ScheduleWakeup',
  'CronCreate',
  'CronDelete',
  'CronList',
  'Monitor',
  'RemoteTrigger',
  'PushNotification',
  'EnterWorktree',
  'ExitWorktree',
]

/** What it's told of an edit in plan mode, before you've agreed to its plan. */
const PLANNING =
  'You are in plan mode: nothing changes until the user agrees to your plan. Finish exploring, then ' +
  'present it with ExitPlanMode.'

/**
 * Said to it at work: the reply stays open while what it runs in the background runs, so it should
 * end its turn rather than poll, and leave nothing running that never ends.
 */
const WORK_NOTE =
  'You are running inside pockagent. A command you run in the background keeps running after you end your turn: ' +
  'pockagent keeps this reply open, and when the command finishes you get its result and carry on. So end your ' +
  'turn rather than waiting or checking on it. Never leave a server or watcher running in the background: the ' +
  'reply can’t finish until it ends, so the user would have to stop it.'

/**
 * How long a reply held open waits, once nothing runs in the background, for the turn Claude Code
 * starts with their result. It comes at once; this is for one that never does (its result was read
 * already, say), so the reply can't hang.
 */
const TURN_GRACE_MS = 10_000

/**
 * A call Claude Code says a person must answer, which even Full access asks about: an ask rule of
 * yours matched it, it's one of its safety checks (a write to its own settings, say, which would
 * outlast the chat), or the ask mustn't be an easy yes (`defaultToNo`). `decisionReasonType` comes
 * with the call though the SDK's types leave it out.
 */
export function mustAsk(asked: Pick<Parameters<CanUseTool>[2], 'matchedAskRule' | 'defaultToNo'>): boolean {
  const reason = (asked as { decisionReasonType?: string }).decisionReasonType
  return !!asked.matchedAskRule || !!asked.defaultToNo || reason === 'rule' || reason === 'safetyCheck'
}

/** Its edit tools, which Edits in Settings → Tools can let go without asking. */
const EDIT_TOOLS = ['Edit', 'MultiEdit', 'Write', 'NotebookEdit']

/** Settings an organisation sets for every Claude Code on the Mac, over everyone else's. */
const MANAGED_SETTINGS = '/Library/Application Support/ClaudeCode/managed-settings.json'

/**
 * Whether Claude Code's edits in the folder go without asking: Edits in Settings → Tools, or with it
 * left as Claude Code has it, the `defaultMode` its settings give (the folder's only once trusted),
 * as it reads them: an organisation's first, then the folder's local and shared ones, then yours.
 * pockagent always starts it in `default` mode, so the card asks for the rest; only the modes that
 * let edits through count here, for edits alone: acceptEdits, and bypassPermissions unless any of
 * them turns it off (`disableBypassPermissionsMode`). `auto`, where a model judges each call, asks.
 */
export async function editsGo(
  configDir: string,
  work: Pick<HarnessWork, 'folder' | 'edits'>,
  trusted: boolean,
  managed = MANAGED_SETTINGS,
): Promise<boolean> {
  if (work.edits) return work.edits === 'allow'
  const permissions = await claudePermissions(configDir, work.folder, trusted, managed)
  const mode = permissions.map((p) => p.defaultMode).find((m) => typeof m === 'string')
  return mode === 'acceptEdits' || (mode === 'bypassPermissions' && !offBypass(permissions))
}

/**
 * Whether Claude Code's settings turn off its bypassPermissions mode (`disableBypassPermissionsMode`),
 * an organisation's most of all: then Full access, picked or the default, doesn't let everything go,
 * and the chat works as Claude Code's own settings say (`editsGo`), as Claude Code itself would.
 */
export async function bypassOff(
  configDir: string,
  folder: string,
  trusted: boolean,
  managed = MANAGED_SETTINGS,
): Promise<boolean> {
  return offBypass(await claudePermissions(configDir, folder, trusted, managed))
}

const offBypass = (permissions: { disableBypassPermissionsMode?: unknown }[]): boolean =>
  permissions.some((p) => p.disableBypassPermissionsMode === 'disable')

/** Claude Code's `permissions` in each settings file, in the order it reads them. */
function claudePermissions(
  configDir: string,
  folder: string,
  trusted: boolean,
  managed: string,
): Promise<{ defaultMode?: unknown; disableBypassPermissionsMode?: unknown }[]> {
  const files = [
    managed,
    ...(trusted ? [join(folder, '.claude', 'settings.local.json'), join(folder, '.claude', 'settings.json')] : []),
    join(configDir, 'settings.json'),
  ]
  return Promise.all(
    files.map(async (file) => {
      try {
        const settings = JSON.parse(await readFile(file, 'utf8')) as {
          permissions?: { defaultMode?: unknown; disableBypassPermissionsMode?: unknown }
        }
        return settings.permissions ?? {}
      } catch {
        return {}
      }
    }),
  )
}

/**
 * Whether Claude Code's own settings let edits in `folder` go without asking, for the mode button's
 * Default ("As in Claude Code" in Settings → Tools): the folder's settings count once you trusted it.
 */
export function claudeEditsGo(
  connection: Pick<ClaudeCodeConnection, 'folder'>,
  folder: string,
  trustFrom: string | null = folder,
): Promise<boolean> {
  const trusted = !!trustFrom && claudeTrusts(join(connection.folder ?? homedir(), '.claude.json'), trustFrom)
  return editsGo(connection.folder ?? join(homedir(), '.claude'), { folder }, trusted).catch(() => false)
}

/**
 * Whether Claude Code's settings turn Full access off in `folder` (`bypassOff`), for the mode button.
 * With no folder (a chat with no project), only yours and your organisation's count, as the runner
 * has it.
 */
export function claudeFullOff(
  connection: Pick<ClaudeCodeConnection, 'folder'>,
  folder: string | null,
  trustFrom = folder,
): Promise<boolean> {
  const trusted = !!trustFrom && claudeTrusts(join(connection.folder ?? homedir(), '.claude.json'), trustFrom)
  return bypassOff(connection.folder ?? join(homedir(), '.claude'), folder ?? homedir(), trusted).catch(() => false)
}

/**
 * Whether a call Claude Code asks about is an edit that goes without its card, edits being allowed:
 * by one of its edit tools, to a file the folder lets go (`editableIn`), and not one it says must
 * ask a person: an ask rule of yours matched it (`permissions.ask`), or the ask mustn't be easy to
 * say yes to (`defaultToNo`).
 */
export function editGoes(
  toolName: string,
  input: Record<string, unknown>,
  asked: Pick<Parameters<CanUseTool>[2], 'matchedAskRule' | 'defaultToNo'>,
  folder: string,
): boolean {
  const path = input.file_path ?? input.notebook_path
  if (!EDIT_TOOLS.includes(toolName) || typeof path !== 'string') return false
  return !asked.matchedAskRule && !asked.defaultToNo && editableIn(folder, path)
}

/**
 * Plain chat with the web (12.22): its own WebSearch and WebFetch only, and turns enough to search,
 * read a page or two and reply. A search goes; a page asks you per site (`canUseTool`).
 */
function webOptions(web: HarnessWeb, canUseTool: CanUseTool, ours: McpServerConfig | null): Partial<Options> {
  return {
    tools: [...(web.search ? ['WebSearch'] : []), ...(web.fetch ? ['WebFetch'] : [])],
    ...(ours && { mcpServers: { [OUR_SERVER]: ours } }),
    maxTurns: WEB_TURNS,
    permissionMode: 'default',
    canUseTool,
  }
}

/** Turns a plain chat with the web gets: a few searches and pages, then the reply. */
const WEB_TURNS = 8

/**
 * Our tools (those for your chats) as an MCP server that runs inside pockagent: Claude Code's tools
 * are its own, and an MCP server is how it takes more. The Agent SDK passes its calls back to this
 * process, where they run as they would for any model. Each is sent up front (`alwaysLoad`), since
 * plain chat has no tool search to find a deferred one. Null without any.
 */
export function ourServer(
  tools: Tool[],
  signal: AbortSignal,
  reply?: { chatId: string; messageId: string },
  callIds?: CallIds,
): McpServerConfig | null {
  const defined = tools.flatMap((tool) =>
    tool.inputSchema instanceof z.ZodObject
      ? [
          sdkTool(
            tool.name,
            tool.description,
            tool.inputSchema.shape,
            async (input, extra) => {
              try {
                // Newer Claude Code names the call in the request; else the hook noted it.
                const named = (extra as { _meta?: Record<string, unknown> } | undefined)?._meta?.[TOOL_USE_ID]
                if (typeof named === 'string') callIds?.drop(tool.name, named)
                const toolCallId = typeof named === 'string' ? named : await callIds?.take(tool.name, input)
                const output = await tool.execute(input, {
                  signal,
                  ...(reply && { reply }),
                  ...(toolCallId && { toolCallId }),
                })
                const text = typeof output === 'string' ? output : JSON.stringify(output)
                return { content: [{ type: 'text' as const, text }] }
              } catch (error) {
                const text = error instanceof Error ? error.message : String(error)
                return { content: [{ type: 'text' as const, text }], isError: true }
              }
            },
            { alwaysLoad: true },
          ),
        ]
      : [],
  )
  return defined.length > 0 ? createSdkMcpServer({ name: OUR_SERVER, tools: defined }) : null
}

/**
 * The IDs of our calls, as Claude Code's PreToolUse hook names them, for the handler that runs
 * them: the SDK passes a tool's handler its input but not its call's ID, and hand_off's worker
 * reports on that call's row. The hook answers before Claude Code calls the tool, so the ID is
 * there by then; one that isn't (no hook ran: the reply has no work) waits a moment, then goes
 * without. Calls to the same tool at once are told apart by their input.
 */
export class CallIds {
  private readonly noted: { tool: string; input: string; id: string }[] = []
  private readonly waiting: { tool: string; input: string; found: (id: string) => void }[] = []

  note(tool: string, input: unknown, id: string): void {
    const key = canonical(input)
    const waiter =
      this.waiting.find((w) => w.tool === tool && w.input === key) ?? this.waiting.find((w) => w.tool === tool)
    if (waiter) {
      this.waiting.splice(this.waiting.indexOf(waiter), 1)
      return waiter.found(id)
    }
    this.noted.push({ tool, input: key, id })
  }

  /** The ID of a call to `tool` with `input`, noted or noted within `wait` ms; else undefined. */
  take(tool: string, input: unknown, wait = 2000): Promise<string | undefined> {
    const key = canonical(input)
    const at = this.noted.findIndex((n) => n.tool === tool && n.input === key)
    const same = at === -1 ? this.noted.findIndex((n) => n.tool === tool) : at
    if (same !== -1) return Promise.resolve(this.noted.splice(same, 1)[0]!.id)
    return new Promise((resolve) => {
      const waiter = { tool, input: key, found: (id: string) => (clearTimeout(timer), resolve(id)) }
      const timer = setTimeout(() => {
        this.waiting.splice(this.waiting.indexOf(waiter), 1)
        resolve(undefined)
      }, wait)
      this.waiting.push(waiter)
    })
  }

  /** Forgets call `id`, which its request named, so a later call to `tool` isn't given it. */
  drop(tool: string, id: string): void {
    const at = this.noted.findIndex((n) => n.tool === tool && n.id === id)
    if (at !== -1) this.noted.splice(at, 1)
  }
}

/** Where Claude Code names the call in a request to an MCP tool, when it does. */
const TOOL_USE_ID = 'claudecode/toolUseId'

/**
 * A call's input as one string, the same however its keys were ordered: the hook sees the input the
 * model wrote, the handler the one its schema parsed. One its schema changed (a default filled in)
 * won't match, and goes by the tool's oldest call instead.
 */
function canonical(input: unknown): string {
  const sorted = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(sorted)
      : value && typeof value === 'object'
        ? Object.fromEntries(
            Object.entries(value)
              .filter(([, v]) => v !== undefined)
              .sort(([a], [b]) => (a < b ? -1 : 1))
              .map(([k, v]) => [k, sorted(v)]),
          )
        : value
  return JSON.stringify(sorted(input ?? {}))
}

/** The models your plan offers, from Claude Code itself. Starts `claude` without sending anything. */
export async function listModels(connection: Pick<ClaudeCodeConnection, 'path' | 'folder'>): Promise<ModelInfo[]> {
  const abortController = new AbortController()
  // Never sends a message; it ends when we abort below.
  const waitForever: AsyncIterable<SDKUserMessage> = {
    [Symbol.asyncIterator]: () => ({
      next: () =>
        new Promise((resolve) =>
          abortController.signal.addEventListener('abort', () => resolve({ done: true, value: undefined })),
        ),
    }),
  }
  const session = query({ prompt: waitForever, options: { ...chatOptions(connection), abortController } })
  try {
    const models = await session.supportedModels()
    return models
      .filter((m) => m.value !== 'default') // "Default" is just another name for one of the others
      .map((m) => ({
        providerId: 'claude-code',
        modelId: m.value,
        name: m.displayName,
        ...(m.resolvedModel ? { resolvesTo: m.resolvedModel } : {}),
        about: m.description,
        billing: 'plan',
        capabilities: thinkingOf(m),
      }))
  } finally {
    abortController.abort()
    session.close()
  }
}

/**
 * Claude Code's built-in commands that work its terminal (its settings, its screen, its own session's
 * bookkeeping) rather than ask the model something: through the SDK they'd do nothing you could see,
 * or something pockagent does its own way (compacting, the model, MCP servers, usage).
 */
const TERMINAL_ONLY = [
  'agents',
  'auto-mode-setup',
  'autocompact',
  'clear',
  'color',
  'compact',
  'config',
  'context',
  'doctor',
  'effort',
  'fast',
  'focus',
  'goal',
  'insights',
  'list-agents',
  'loop',
  'mcp',
  'model',
  'output-style',
  'recap',
  'reload-plugins',
  'reload-skills',
  'rename',
  'usage',
  'workflow-launch-exec',
]

/**
 * Claude Code's own `/` commands for working in `folder` (its built-in ones, like /compact and /review,
 * and yours and the folder's from their `commands` folders), from Claude Code itself. Starts `claude`
 * there without sending anything, set up as working there would be.
 */
export async function listCommands(
  connection: Pick<ClaudeCodeConnection, 'path' | 'folder'>,
  folder: string,
  trustFrom = folder,
): Promise<HarnessCommand[]> {
  const abortController = new AbortController()
  const waitForever: AsyncIterable<SDKUserMessage> = {
    [Symbol.asyncIterator]: () => ({
      next: () =>
        new Promise((resolve) =>
          abortController.signal.addEventListener('abort', () => resolve({ done: true, value: undefined })),
        ),
    }),
  }
  const trusted = claudeTrusts(join(connection.folder ?? homedir(), '.claude.json'), trustFrom)
  const session = query({
    prompt: waitForever,
    options: {
      ...chatOptions(connection),
      cwd: folder,
      settingSources: trusted ? ['user', 'project', 'local'] : ['user'],
      skills: 'all',
      env: { ...claudeEnv(connection.path, connection.folder), CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' },
      abortController,
    },
  })
  try {
    const all = await session.supportedCommands()
    return all
      .filter((c) => !c.name.startsWith('_') && !(c.builtin && TERMINAL_ONLY.includes(c.name)))
      .map((c) => ({
        name: c.name,
        description: c.description,
        ...(c.argumentHint && { argumentHint: c.argumentHint }),
        ...(c.builtin && { builtin: true as const }),
      }))
  } finally {
    abortController.abort()
    session.close()
  }
}

/**
 * The effort Claude Code will send with the next message, after its model's levels and any limit
 * on it: the `get_settings` control request's `applied.effort`. The Agent SDK has the method but
 * not its type yet. Undefined if this CLI can't say within a few seconds, or the run is stopped
 * first, so a stopped reply never waits on it.
 */
async function appliedEffort(session: Query, signal: AbortSignal): Promise<EffortLevel | null | undefined> {
  const settings = session as Query & { getSettings?(): Promise<{ applied?: { effort?: EffortLevel | null } }> }
  if (!settings.getSettings || signal.aborted) return undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped: (() => void) | undefined
  const giveUp = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), 5000)
    stopped = () => resolve(undefined)
    signal.addEventListener('abort', stopped, { once: true })
  })
  const applied = settings.getSettings().then(
    (s) => s.applied?.effort,
    () => undefined,
  )
  try {
    return await Promise.race([applied, giveUp])
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', stopped!)
  }
}

/**
 * Since Agent SDK 0.3.333, your MCP servers go to Claude Code on its input, not its command line,
 * where anyone on the Mac could read their keys. A Claude Code before 2.1.326 (16 November 2026)
 * can't read them there, and the SDK ends the session with a message for developers: one when it
 * says its version, another when it doesn't know the flag at all (`--await-initialize`).
 */
export function tooOld(error: unknown): unknown {
  const message = error instanceof Error ? error.message : String(error)
  if (!/too old to read MCP servers|--await-initialize\), which needs Claude Code/i.test(message)) return error
  return new Error(
    'Your Claude Code is too old for your MCP servers. Update it (`claude update`, or `brew upgrade claude-code`), then try again.',
    { cause: error },
  )
}

export function claudeCodeModel(connection: ClaudeCodeConnection, modelId: string): LanguageModelV4 {
  const runClaude: RunClaude = ({ system, content, effort, thinkingOff, showThinking, abortSignal, work, web }) => {
    const abortController = new AbortController()
    abortSignal?.addEventListener('abort', () => abortController.abort(), { once: true })
    // A call its permissions would ask about asks you on its card; a no goes back as why. In plain
    // chat (12.22) a search goes, being the web toggle's yes, and a page asks per site.
    const denied = new Set<string>()
    // Its own `.claude.json` says which folders you trusted, and its settings say how it edits.
    const configDir = connection.folder ?? join(homedir(), '.claude')
    // A fork's code (15.11) is never trusted, not even through a folder above it you trusted.
    const trusted =
      !!work &&
      !work.worktreeForeign &&
      claudeTrusts(join(connection.folder ?? homedir(), '.claude.json'), work.trustFrom ?? work.folder)
    // Claude Code's own setting, for a chat on Default with Edits left as Claude Code has it.
    let ownEdits: Promise<boolean> | undefined
    const editsAllowed = (edits: HarnessWork['edits']): Promise<boolean> =>
      edits
        ? Promise.resolve(edits === 'allow')
        : (ownEdits ??= editsGo(configDir, { folder: work!.folder }, trusted).catch(() => false))
    // Full access with bypassPermissions turned off in Claude Code's settings works as they say.
    let fullOff: Promise<boolean> | undefined
    const fullGoes = (): Promise<boolean> =>
      (fullOff ??= bypassOff(configDir, work?.folder ?? homedir(), trusted).catch(() => false)).then((off) => !off)
    // In plan mode, until you agree to its plan: Claude Code asks the host about an edit there
    // rather than refusing it (seen in the harness check), so pockagent refuses it.
    let planning = work?.mode === 'plan'
    // Ours (the tools for your chats) go without asking, unless the reply read outside text since;
    // those that only read go regardless. They're shown and asked about by their own names. At work
    // it can also ask you for a secret a command needs, which goes into a file for this reply.
    const secrets = new ReplySecrets()
    abortController.signal.addEventListener('abort', () => void secrets.clear(), { once: true })
    const ours = work ? [...(work.tools ?? []), requestSecretTool(secrets)] : (web?.tools ?? [])
    const callIds = work ? new CallIds() : undefined
    const server = ourServer(ours, abortController.signal, work?.reply ?? web?.reply, callIds)
    const canUseTool: CanUseTool = async (asName, input, options) => {
      const { signal, toolUseID, ...asked } = options
      if (!work && asName === 'WebSearch') return { behavior: 'allow', updatedInput: input }
      const own = ours.find((t) => t.name === ourTool(asName))
      const how = own ? await howOursAsk(own, input) : null
      if (how?.goes) return { behavior: 'allow', updatedInput: input }
      const toolName = own?.name ?? asName
      // A call that could read a secret you gave (it names its path) always asks: it could print it.
      const readsSecret = toolName !== REQUEST_SECRET_TOOL && secrets.mustAsk(input)
      if (planning && EDIT_TOOLS.includes(toolName)) {
        denied.add(toolUseID)
        return { behavior: 'deny', message: PLANNING }
      }
      if (toolName === REQUEST_SECRET_TOOL && secrets.ranInBackground()) {
        denied.add(toolUseID)
        return { behavior: 'deny', message: SECRET_AFTER_BACKGROUND }
      }
      const approve = work?.approve ?? web!.approve
      // What the chat's mode lets go without its card, as the mode is now (you may have picked
      // another since it started).
      const lets = async (): Promise<'edits' | 'full' | undefined> => {
        // Plain chat with no project: Full access or Ask, nothing between.
        if (!work) {
          const full = (await web?.now?.().catch(() => undefined)) ?? !!web?.full
          return full && (await fullGoes()) && !alwaysAsks(toolName) && !mustAsk(asked) ? 'full' : undefined
        }
        const now = (await work.now?.().catch(() => undefined)) ?? work
        // Full access: everything goes but what only you can answer (its questions and plan), and
        // what must ask a person (`mustAsk`).
        // Unless Claude Code's settings turn bypassPermissions off: then as they say.
        const full = now.mode === 'full' && (await fullGoes())
        if (full && !alwaysAsks(toolName) && !mustAsk(asked)) return 'full'
        // An edit in the folder, with edits allowed (unless the reply has read outside text since:
        // the approver asks then, 9.19).
        // Full access turned off leaves edits to Claude Code's settings (`now.edits` is unset then).
        if (now.mode === 'plan' || !(await editsAllowed(now.edits))) return undefined
        return editGoes(toolName, input, asked, work.folder) ? 'edits' : undefined
      }
      // Ours that never ask go without a card too (unless the reply has read outside text). One of
      // ours that asks every time asks whatever the mode, as one that could read a secret does.
      const always = readsSecret || !!how?.always
      const allowed = always ? undefined : ((await lets()) ?? (how?.quiet ? ('no-ask' as const) : undefined))
      const answer = await approve(
        {
          toolCallId: toolUseID,
          toolName,
          input,
          ...(allowed && { allowed }),
          ...((work?.now ?? web?.now) && !always && { lets }),
          ...(readsSecret && { readsSecret }),
          ...(how?.always && { asksEachTime: true }),
          ...(how?.summary && { summary: how.summary }),
        },
        signal,
      )
      // Your secret goes into a file, and the call goes on with the file's path, never the secret.
      if (answer.allow && toolName === REQUEST_SECRET_TOOL) {
        const given = secretAnswer(input, answer.answers?.[SECRET_ANSWER]?.[0], secrets)
        if ('input' in given) return { behavior: 'allow', updatedInput: given.input }
        denied.add(toolUseID)
        return { behavior: 'deny', message: given.refused }
      }
      // A question it asked (AskUserQuestion) goes on with what you picked: the SDK leaves asking to us.
      if (answer.allow && answer.answers) {
        return { behavior: 'allow', updatedInput: { ...input, answers: claudeAnswers(answer.answers) } }
      }
      if (answer.allow && toolName === 'ExitPlanMode') planning = false
      // A secret's file came while it waited on a card that didn't say so (another call's, allowed
      // first): it asks again, saying so.
      if (answer.allow && !readsSecret && toolName !== REQUEST_SECRET_TOOL && secrets.mustAsk(input)) {
        return canUseTool(asName, input, options)
      }
      // The secrets it names are there for it, until it ends (the PostToolUse hooks).
      if (answer.allow && readsSecret) await secrets.show(toolUseID, secrets.namedBy(input))
      if (answer.allow) return { behavior: 'allow', updatedInput: input }
      denied.add(toolUseID)
      return {
        behavior: 'deny',
        message: answer.reason ? `The user said no, and why: ${answer.reason}` : 'The user said no.',
      }
    }
    // A call of ours that's refused never reaches its handler: its ID, noted by the hook before
    // permission, mustn't go to a later call with the same input (hand_off's row).
    const permit: CanUseTool = async (asName, input, options) => {
      const said = await canUseTool(asName, input, options)
      const own = ourTool(asName)
      if (said?.behavior === 'deny' && own) callIds?.drop(own, options.toolUseID)
      return said
    }
    // At work, the input stays open for what you send while it works, which goes in at its next
    // step (`priority: 'next'`), as in its terminal. It closes once the task has its result, unless
    // commands it left running in the background still run: then the reply stays open, and Claude
    // Code starts a turn of its own with their result when they end (it only does that while its
    // input is open). What you send meanwhile starts a turn at once, as in its terminal.
    let finished = false
    const waiting: { wake?: () => void } = {}
    let steered = false
    const steers = work?.steers
    // What it left running in the background, as Claude Code last listed it (a level, not start and
    // end events to pair), without its housekeeping (`ambient`). Each command's line comes from the
    // call that started it, which Claude Code may name after listing it.
    let live: { id: string; description: string; agent?: true }[] = []
    const commandOf = new Map<string, string>()
    const taskCommand = new Map<string, string>()
    // Each subagent's task by its hand-off's call, for Stop, and the ones Stop was pressed on.
    const agentTask = new Map<string, string>()
    const stopping = new Set<string>()
    const background = (): BackgroundCommand[] =>
      live.map((task) => {
        const command = taskCommand.get(task.id)
        return { ...task, ...(command && { command }) }
      })
    // Ones that ended with their result not yet read: Claude Code adds it to the next request, or
    // starts a turn with it once the one running ends. A tool's result after it means a request
    // went out with it; a turn starting reads it too.
    const everLive = new Set<string>()
    const unread = new Set<string>()
    // Its last turn ended with some still running, or unread: the reply reads on for the turn
    // they'll start.
    let holding = false
    let grace: ReturnType<typeof setTimeout> | undefined
    const release = (): void => {
      clearTimeout(grace)
      grace = undefined
      holding = false
      finished = true
      waiting.wake?.()
    }
    // Nothing runs any more: the turn with their result should start now. If none does, end.
    const awaitTurn = (): void => {
      if (holding && !live.length && !grace) grace = setTimeout(release, TURN_GRACE_MS)
    }
    const prompt = (async function* (): AsyncGenerator<SDKUserMessage> {
      yield { type: 'user', parent_tool_use_id: null, message: { role: 'user', content } }
      const stop = steers?.subscribe(() => waiting.wake?.())
      try {
        while (!finished && !abortController.signal.aborted) {
          const text = steers?.take()
          if (text && steers) {
            steered = true
            yield { type: 'user', parent_tool_use_id: null, message: { role: 'user', content: text }, priority: 'next' }
            steers.delivered(text)
            continue
          }
          await new Promise<void>((resolve) => {
            waiting.wake = resolve
            abortController.signal.addEventListener('abort', () => resolve(), { once: true })
          })
          delete waiting.wake
        }
      } finally {
        stop?.()
      }
    })()
    /** Keeps track of what runs in the background, from the messages that say. */
    const track = (message: SDKMessage): void => {
      if (message.type === 'user' && Array.isArray(message.message.content)) {
        if (message.message.content.some((block) => block.type === 'tool_result')) unread.clear()
        return
      }
      if (message.type === 'assistant') {
        for (const block of message.message.content)
          if (block.type === 'tool_use' && block.name === 'Bash') {
            const command = (block.input as { command?: unknown }).command
            if (typeof command === 'string') commandOf.set(block.id, command)
          }
        return
      }
      if (message.type !== 'system') return
      if (message.subtype === 'task_started') {
        const command = message.tool_use_id ? commandOf.get(message.tool_use_id) : undefined
        if (command) taskCommand.set(message.task_id, command)
        if (message.task_type === 'local_agent' && message.tool_use_id)
          agentTask.set(message.tool_use_id, message.task_id)
        // One moved to the background counts as one run there (a secret can't be asked for after).
        if (message.is_backgrounded) secrets.noteBackground()
      } else if (message.subtype === 'task_updated' && message.patch.is_backgrounded) {
        secrets.noteBackground()
      } else if (message.subtype === 'task_notification') {
        if (everLive.has(message.task_id)) unread.add(message.task_id)
      } else if (message.subtype === 'background_tasks_changed') {
        live = message.tasks
          .filter((task) => !task.ambient)
          .map((task) => ({
            id: task.task_id,
            description: task.description,
            ...(task.task_type === 'local_agent' && { agent: true as const }),
          }))
        for (const task of live) everLive.add(task.id)
        // One of several ended. Once they all have, the turn that starts says so (`init`).
        if (holding && live.length) work?.onWaiting?.(background())
        awaitTurn()
      }
    }
    const session = query({
      prompt,
      options: {
        ...chatOptions(connection),
        // Without it, each run also makes a small Haiku call of its own (about 1,200 tokens in) on
        // your plan. Not for listModels: it also stops the CLI fetching its newest model list.
        // A worktree's port and chat (15.1b) reach the commands it runs through its environment.
        env: {
          ...claudeEnv(connection.path, connection.folder),
          CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
          ...work?.env,
        },
        model: modelId,
        systemPrompt: system,
        ...(effort ? { effort } : {}),
        // The SDK's option, not CLAUDE_CODE_DISABLE_THINKING, which Opus 5 and Sonnet 5 ignore.
        ...(thinkingOff ? { thinking: THINKING_OFF } : showThinking ? { thinking: SHOW_THINKING } : {}),
        includePartialMessages: true,
        abortController,
        ...(work && workOptions(work, trusted, permit, system, server, secrets, callIds)),
        ...(!work && web && webOptions(web, canUseTool, server)),
      },
    })
    const messages = (async function* () {
      try {
        for await (const message of session) {
          track(message)
          // A call's result: its secrets' files go, if a hook didn't see it end (one that never ran).
          if (message.type === 'user' && Array.isArray(message.message.content)) {
            for (const block of message.message.content) {
              if (block.type === 'tool_result') await secrets.hide(block.tool_use_id)
            }
          }
          // A turn starts again (what they left running ended, or you sent something).
          if (message.type === 'system' && message.subtype === 'init') {
            unread.clear()
            if (holding) {
              clearTimeout(grace)
              grace = undefined
              holding = false
              work?.onWaiting?.(null)
            }
          }
          // The task has its result: no more goes in, so the session can end. Unless what it left
          // running in the background still runs, or ended during its last step, at work: the
          // reply waits for the turn Claude Code starts with their result. Not beside a secret,
          // which a command left running could read: the reply ends, and stops it, as before.
          if (message.type === 'result') {
            holding =
              !!work &&
              !work.aside &&
              (live.length > 0 || unread.size > 0) &&
              !secrets.held() &&
              !abortController.signal.aborted
            if (holding) {
              // Only ones that ended: their turn starts at once, with nothing to wait for between.
              if (live.length) work!.onWaiting?.(background())
              awaitTurn()
            } else release()
          }
          yield message
        }
      } catch (error) {
        throw tooOld(error)
      } finally {
        clearTimeout(grace)
        session.close()
        // The reply is over: the secrets you gave in it go.
        void secrets.clear()
      }
    })()
    return {
      messages,
      effort: appliedEffort(session, abortController.signal),
      ...((work || web) && { denied }),
      ...(steers && { steered: () => steered }),
      ...(work && { waiting: () => holding }),
      ...(work && {
        stopSubagent: async (toolCallId: string) => {
          const task = agentTask.get(toolCallId)
          if (!task || abortController.signal.aborted) return false
          // Pressed again while the first stop is on its way: that one still counts.
          const first = !stopping.has(toolCallId)
          stopping.add(toolCallId)
          try {
            await session.stopTask(task)
            return true
          } catch {
            // It had ended already.
            if (first) stopping.delete(toolCallId)
            return false
          }
        },
        stopping,
      }),
    }
  }
  return new ClaudeCodeModel(modelId, runClaude)
}
