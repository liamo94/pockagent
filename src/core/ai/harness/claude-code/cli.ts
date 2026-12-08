import { execFile } from 'node:child_process'
import { accessSync, constants, mkdtempSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { query, type EffortLevel, type Options, type Query, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import type { LanguageModelV4 } from '@ai-sdk/provider'
import type { ModelInfo } from '@shared/types'
import { ClaudeCodeModel, type RunClaude } from './model'

/** How to reach Claude Code: saved in state.json once you connect. */
export interface ClaudeCodeConnection {
  path: string
  /** e.g. "Pro plan", shown in Settings. */
  account: string
}

const run = promisify(execFile)

/**
 * Chat through Claude Code, the official CLI you've installed and signed in to. pockagent never
 * sees your Claude login: it runs `claude` and Claude Code signs in on its own, so usage counts
 * against your Claude plan. Tools are switched off, so it can only chat.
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
function claudeEnv(path: string): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {
    ...process.env,
    // npm installs of claude need the `node` that sits next to them.
    PATH: [dirname(path), process.env.PATH].filter(Boolean).join(delimiter),
    CLAUDE_AGENT_SDK_CLIENT_APP: 'pockagent',
  }
  for (const name of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDECODE', 'ELECTRON_RUN_AS_NODE']) {
    delete env[name]
  }
  return env
}

interface AuthStatus {
  loggedIn?: boolean
  authMethod?: string
  subscriptionType?: string
}

/** Checks Claude Code is signed in with a Claude plan. Returns the account label, or throws a readable error. */
export async function readAccount(path: string): Promise<string> {
  let output: string
  try {
    output = (await run(path, ['auth', 'status', '--json'], { env: claudeEnv(path), timeout: 20_000 })).stdout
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
  if (!status.loggedIn)
    throw new Error('Claude Code isn’t signed in. Run `claude` in Terminal and sign in, then try again.')
  if (status.authMethod !== 'claude.ai') {
    throw new Error(
      'Claude Code is signed in with an API key, not a Claude plan. Add that key as an Anthropic key instead.',
    )
  }
  const plan = status.subscriptionType
  return plan ? `${plan.charAt(0).toUpperCase()}${plan.slice(1)} plan` : 'Claude plan'
}

/** An empty folder for Claude Code to run in, so it never reads or picks up a project. */
let workDir: string | undefined
const emptyDir = (): string => (workDir ??= mkdtempSync(join(tmpdir(), 'pockagent-claude-')))

/** Plain chat: no tools, MCP servers, skills, settings files or saved sessions. */
function chatOptions(path: string): Options {
  return {
    pathToClaudeCodeExecutable: path,
    cwd: emptyDir(),
    env: claudeEnv(path),
    tools: [],
    mcpServers: {},
    strictMcpConfig: true,
    settingSources: [],
    skills: [],
    persistSession: false,
    maxTurns: 1,
  }
}

/** The models your plan offers, from Claude Code itself. Starts `claude` without sending anything. */
export async function listModels(path: string): Promise<ModelInfo[]> {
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
  const session = query({ prompt: waitForever, options: { ...chatOptions(path), abortController } })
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
        // Thinking is only ours to set through `--effort`, so a model without it doesn't count as
        // thinking here, whatever the catalogue says. Claude Code can't turn thinking off.
        capabilities: m.supportsEffort
          ? { reasoning: true, ...(m.supportedEffortLevels ? { reasoningLevels: m.supportedEffortLevels } : {}) }
          : { reasoning: false },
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

export function claudeCodeModel(connection: ClaudeCodeConnection, modelId: string): LanguageModelV4 {
  const runClaude: RunClaude = ({ system, content, effort, abortSignal }) => {
    const abortController = new AbortController()
    abortSignal?.addEventListener('abort', () => abortController.abort(), { once: true })
    const prompt = (async function* () {
      yield { type: 'user' as const, parent_tool_use_id: null, message: { role: 'user' as const, content } }
    })()
    const session = query({
      prompt,
      options: {
        ...chatOptions(connection.path),
        // Without it, each run also makes a small Haiku call of its own (about 1,200 tokens in) on
        // your plan. Not for listModels: it also stops the CLI fetching its newest model list.
        env: { ...claudeEnv(connection.path), CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' },
        model: modelId,
        systemPrompt: system,
        ...(effort ? { effort } : {}),
        includePartialMessages: true,
        abortController,
      },
    })
    const messages = (async function* () {
      try {
        yield* session
      } finally {
        session.close()
      }
    })()
    return { messages, effort: appliedEffort(session, abortController.signal) }
  }
  return new ClaudeCodeModel(modelId, runClaude)
}
