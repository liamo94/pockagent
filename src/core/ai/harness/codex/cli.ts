import { execFile } from 'node:child_process'
import { accessSync, constants, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { promisify } from 'node:util'
import type { LanguageModelV4 } from '@ai-sdk/provider'
import type { ModelInfo } from '@shared/types'
import { claudeToolScope } from '../claude-code/tools'
import { openCodex, type CodexConnection } from './app-server'
import { CodexModel, codexModelInfo, type CodexEvent, type RunCodex } from './model'
import { codexItemCall, unwrapCommand } from './tools'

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

export function codexModel(connection: CodexSetup, modelId: string): LanguageModelV4 {
  const runCodex: RunCodex = ({ system, content, effort, abortSignal, work }) => {
    const out = queue()
    const denied = new Set<string>()
    void (async () => {
      const codex = await openCodex(connection.path, codexEnv(connection.path), work?.folder ?? workDir())
      let turn: { threadId: string; turnId: string } | null = null
      const stop = (): void => {
        if (turn) void codex.request('turn/interrupt', turn).catch(() => {})
        setTimeout(() => codex.close(), 1000).unref()
      }
      abortSignal?.addEventListener('abort', stop, { once: true })
      codex.onClose((reason) => out.finish(new Error(reason)))
      // What it's about to edit, by item, for the card and the copy outside git (9.16).
      const items = new Map<string, { type: string; [field: string]: unknown }>()
      codex.onNotification((method, params) => {
        const item = (params as { item?: { id: string; type: string } }).item
        if (method === 'item/started' && item) items.set(item.id, item)
        out.push({ method, params })
        if (method === 'turn/completed') {
          out.finish()
          codex.close()
        }
      })
      codex.onRequest(async (method, params) => {
        const p = params as { itemId: string; command?: string | null }
        if (!work) return { decision: 'decline' }
        if (method === 'item/commandExecution/requestApproval') {
          const command = unwrapCommand(p.command ?? '')
          const scope = claudeToolScope('Bash', { command })
          const { summary } = codexItemCall({ type: 'commandExecution', command }, work.folder)!
          const answer = await work.approve(
            { toolCallId: p.itemId, toolName: 'shell', input: { command }, summary, ...(scope && { scope }) },
            abortSignal ?? new AbortController().signal,
          )
          if (!answer.allow) denied.add(p.itemId)
          return { decision: answer.allow ? 'accept' : 'decline' }
        }
        if (method === 'item/fileChange/requestApproval') {
          const item = items.get(p.itemId) ?? { type: 'fileChange', changes: [] }
          const call = codexItemCall(item, work.folder)!
          const answer = await work.approve(
            { toolCallId: p.itemId, toolName: 'apply_patch', input: call.input, summary: call.summary },
            abortSignal ?? new AbortController().signal,
          )
          if (!answer.allow) {
            denied.add(p.itemId)
            return { decision: 'decline' }
          }
          // Outside git, a copy of each file first (9.16).
          for (const change of (item.changes as { path: string }[] | undefined) ?? []) {
            await work.beforeEdit?.(change.path).catch(() => {})
          }
          return { decision: 'accept' }
        }
        // It asking you something else (more permissions, a question): not here yet.
        return { decision: 'decline' }
      })
      const settings = work
        ? {
            cwd: work.folder,
            approvalPolicy: 'untrusted',
            sandbox: 'workspace-write',
            ...(system && { developerInstructions: system }),
          }
        : { cwd: workDir(), approvalPolicy: 'never', sandbox: 'read-only', baseInstructions: system, ephemeral: true }
      const started = work?.sessionId
        ? await codex.request<{ thread: { id: string } }>('thread/resume', {
            threadId: work.sessionId,
            model: modelId,
            ...settings,
          })
        : await codex.request<{ thread: { id: string } }>('thread/start', { model: modelId, ...settings })
      work?.onSession(started.thread.id)
      const begun = await codex.request<{ turn: { id: string } }>('turn/start', {
        threadId: started.thread.id,
        input: content,
        ...(effort && { effort }),
      })
      turn = { threadId: started.thread.id, turnId: begun.turn.id }
      if (abortSignal?.aborted) stop()
    })().catch((error: Error) => out.finish(error))
    return { events: out.events, denied }
  }
  return new CodexModel(modelId, runCodex)
}
