import { describeClaudeTool } from '../claude-code/tools'
import { ourTool, type HarnessWork } from '../work'
import type { ReplySecrets } from '../../tools/request-secret'
import { codexItemCall, unwrapCommand } from './tools'

/**
 * request_secret for Codex (15.12b), kept as Claude Code's is (tools/request-secret.ts): a secret's
 * file is there only while a call you allowed runs, and every call that names it, or comes while
 * it's there, asks on its card even in Full access. Claude Code asks pockagent in its own process
 * (a PreToolUse hook); Codex can only run a program as its hook, so a `curl` posts each call to our
 * server's `/hook` before it runs and after (`SECRET_HOOKS`), and this answers.
 *
 * The model's commands run as you, so they can see what the hook's program needs (its address and
 * token, in the environment) and could post a call of their own. So a call counts only once Codex
 * has said its hook is running for it (`hook/started`, on Codex's own output, which commands can't
 * write to), the command Codex then starts must be the one you allowed, and since its hook posts
 * once, a second post for the same call cancels both (its card, and its file). An end (PostToolUse)
 * counts only once Codex has said that hook is running too. While a secret is held, any tool Codex
 * starts that didn't pass here, or text written to a command left running (`write_stdin`, which has
 * no hook), stops the reply and forgets it. Only a command, or one of ours, may name a secret.
 */

/**
 * The hook's program: `-q` so no `~/.curlrc` changes it, and never through a proxy. The token is
 * read from the environment by curl itself (`--variable`, curl 8.3; macOS 15 has 8.7), not put in
 * its arguments by the shell, where `ps` would show it while a card waits (end-of-phase review of
 * Phase 15).
 */
export const SECRET_HOOK_COMMAND =
  '/usr/bin/curl -q -sS --fail --noproxy "*" --proto =http --max-time 3600 ' +
  '--variable %POCKAGENT_HOOK_TOKEN --expand-header "Authorization: Bearer {{POCKAGENT_HOOK_TOKEN}}" ' +
  '-H "Content-Type: application/json" --data-binary @- "$POCKAGENT_HOOK_URL"'

/**
 * Codex's hooks for a reply that may hold a secret, as its config has them. One that can't reach
 * pockagent blocks the call. The same every reply, so Codex's hash of them (its trust) stays put.
 */
export const SECRET_HOOKS = {
  PreToolUse: [
    { matcher: null, hooks: [{ type: 'command', command: SECRET_HOOK_COMMAND, timeout: 3600, onFailure: 'block' }] },
  ],
  PostToolUse: [
    { matcher: null, hooks: [{ type: 'command', command: SECRET_HOOK_COMMAND, timeout: 60, onFailure: 'continue' }] },
  ],
}

/** Codex's items that act (and so must have passed the hook while a secret is held). */
const ACTING = [
  'commandExecution',
  'fileChange',
  'mcpToolCall',
  'dynamicToolCall',
  'collabAgentToolCall',
  'imageView',
  'subAgentActivity',
]

/** How long a call the hook let go has to start before it counts as never having run. */
const START_WAIT = 10_000
/** How long a post waits for Codex to say its hook is running. */
const ANNOUNCE_WAIT = 2_000

interface HookInput {
  hook_event_name?: string
  tool_name?: string
  tool_input?: unknown
  tool_use_id?: string
}

type Item = { id: string; type: string; [field: string]: unknown }

const deny = (reason: string) => ({
  hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason },
})

/** Said to the model while a secret's card is open or its file is there. */
export const SECRET_BUSY =
  'Wait: a command that reads a secret the user gave is running or waiting for them. Try again once it has finished.'
/** Said to a post for a call Codex never said it's running a hook for. */
export const UNMATCHED = 'pockagent couldn’t match this call to Codex’s.'
/** Said to both posts for one call: one of them wasn't Codex's. */
export const TWICE = 'pockagent got two answers for this call, so neither counts. Run it again.'
/** Said to a tool other than a command that names a secret. */
export const ONLY_COMMANDS =
  'Only a shell command can read a secret the user gave: name its path in the command that needs it.'
/** Said when a call reading a secret would run beside another command still running. */
export const SECRET_BESIDE =
  'Another command of yours is still running, and it could read the secret while this one uses it. Wait for it ' +
  'to finish (or stop it), then run this again.'

export class CodexSecretGate {
  /** Whether Codex said our hooks are trusted and on, for this thread: without them, no secret. */
  trusted = false
  /** The hooks Codex said it's running, as `pre:<id>` and `post:<id>`, and the posts waiting on one. */
  private announced = new Set<string>()
  private waiting = new Map<string, Set<() => void>>()
  /** Calls a post has answered for, each with what stops its card (a second post for it). */
  private claimed = new Map<string, AbortController>()
  /** Let go here, by id, and when. */
  private passed = new Map<string, number>()
  private started = new Set<string>()
  private running = new Set<string>()
  /** Calls allowed to read a secret's file, by id: the command allowed (empty for another tool). */
  private approved = new Map<string, string>()
  /** A fork's commands you allowed on their card (`foreign`), so Codex's own question is answered. */
  private forkAllowed = new Set<string>()
  private asking = false
  private backgrounded = false
  private timers = new Map<string, ReturnType<typeof setTimeout>>()

  constructor(
    private secrets: ReplySecrets,
    private deps: {
      approve: HarnessWork['approve']
      /** Stops the reply, saying why in the log. */
      stop(why: string): void
      denied: Set<string>
      folder: string
      /**
       * Working in a fork's code (15.11): each command asks on its card, even one your own rules in
       * Codex would let go, which never reaches Codex's asking (end-of-phase review of Phase 15).
       */
      foreign?: boolean
    },
  ) {}

  /** Why the model can't ask for a secret now, or null when it can. */
  refuses(): string | null {
    if (!this.trusted)
      return 'pockagent couldn’t check your commands in this reply (Codex didn’t run its hooks), so it can’t keep a secret. Tell the user.'
    if (this.backgrounded)
      return (
        'A command you left running in this reply could read the secret while a command uses it, so it can’t be ' +
        'asked for now. Tell the user, and ask for it in a new reply without leaving commands running.'
      )
    if (this.running.size > 0) return SECRET_BESIDE
    return null
  }

  /** Whether Codex's own question about a call is already answered: you allowed it on the secret's card. */
  answered(itemId: string): boolean {
    return this.approved.has(itemId) || this.forkAllowed.has(itemId)
  }

  /** Each notification from Codex, in order. */
  notification(method: string, params: unknown): void {
    const p = params as {
      run?: { id?: string; eventName?: string; status?: string }
      item?: Item
      itemId?: string
      stdin?: string
    }
    if ((method === 'hook/started' || method === 'hook/completed') && p.run?.id) {
      const id = p.run.id.slice(p.run.id.lastIndexOf(':') + 1)
      const event = { preToolUse: 'pre', postToolUse: 'post' }[p.run.eventName ?? '']
      if (method === 'hook/started' && event) {
        this.announced.add(`${event}:${id}`)
        for (const wake of this.waiting.get(`${event}:${id}`) ?? []) wake()
      }
      // Its hook gave up or was stopped: the call won't run, so its file goes, and it isn't waited on.
      if (method === 'hook/completed' && p.run.eventName === 'preToolUse' && p.run.status !== 'completed') {
        this.passed.delete(id)
        this.hide(id)
      }
      return
    }
    if (method === 'item/commandExecution/terminalInteraction') {
      // Text written to a command left running (write_stdin) passes no hook. Checking on it, with
      // nothing written, is how Codex waits for one.
      this.backgrounded = true
      if (p.stdin && this.secrets.held()) this.fail('Codex wrote to a command left running while a secret was held.')
      return
    }
    const item = p.item
    if (!item || !ACTING.includes(item.type)) return
    // A subagent that finished or was stopped: news of one, not a call (its own calls pass here).
    if (item.type === 'subAgentActivity' && (item.kind === 'completed' || item.kind === 'interrupted')) return
    if (method === 'item/started') {
      this.started.add(item.id)
      clearTimeout(this.timers.get(item.id))
      if (item.type === 'commandExecution') this.running.add(item.id)
      const allowed = this.approved.get(item.id)
      if (allowed !== undefined && item.type === 'commandExecution') {
        const command = unwrapCommand(String(item.command ?? ''))
        if (allowed && command !== allowed) this.fail('Codex started another command than the one you allowed.')
      } else if (this.secrets.held() && !this.passed.has(item.id)) {
        this.fail(`Codex used a tool (${item.type}) that pockagent’s check didn’t see while a secret was held.`)
      }
    } else if (method === 'item/completed') {
      this.running.delete(item.id)
      this.passed.delete(item.id)
      this.hide(item.id)
    }
  }

  /** A hook's post: its output, as Codex reads it. */
  async hook(input: unknown, signal: AbortSignal): Promise<unknown> {
    const {
      hook_event_name: event,
      tool_name: name = '',
      tool_input: toolInput,
      tool_use_id: id,
    } = (input ?? {}) as HookInput
    // A call's end, once Codex said its hook is running: a post of a command's own can't hide a file
    // early, or while it's being written.
    if (event === 'PostToolUse') {
      if (id && (await this.announcedSoon('post', id, signal))) this.hide(id)
      return {}
    }
    if (event !== 'PreToolUse') return {}
    // Only a call Codex said it's running the hook for.
    if (!id || !(await this.announcedSoon('pre', id, signal))) return deny(UNMATCHED)
    // Its hook posts once: a second post means one wasn't Codex's, so neither counts (15.12 review).
    if (this.claimed.has(id)) {
      this.claimed.get(id)!.abort()
      this.hide(id)
      return deny(TWICE)
    }
    const claim = new AbortController()
    this.claimed.set(id, claim)
    // While a secret's card is open or its file is there, nothing else runs.
    if (this.asking || this.approved.size > 0) return deny(SECRET_BUSY)
    if (this.deps.foreign && name === 'Bash' && !this.secrets.mustAsk(toolInput))
      return this.forkAsks(id, String((toolInput as { command?: unknown })?.command ?? ''), signal, claim.signal)
    // Ours ask on their own card when they name a secret (readsSecret, in the server's `ask`).
    if (!this.secrets.mustAsk(toolInput) || ourTool(name)) return this.pass(id)
    // Only a command reads one: another tool (an edit, an MCP server's) could move or keep it.
    if (name !== 'Bash' && this.secrets.names(toolInput)) return deny(ONLY_COMMANDS)
    if (this.others(id)) return deny(SECRET_BESIDE)
    const command = name === 'Bash' ? String((toolInput as { command?: unknown })?.command ?? '') : ''
    const call =
      name === 'Bash'
        ? {
            toolName: 'shell',
            input: { command },
            summary: codexItemCall({ type: 'commandExecution', command }, this.deps.folder)!.summary,
          }
        : {
            toolName: name,
            input: (toolInput ?? {}) as Record<string, unknown>,
            summary: describeClaudeTool(name, (toolInput ?? {}) as Record<string, unknown>, this.deps.folder),
          }
    this.asking = true
    try {
      const stops = AbortSignal.any([signal, claim.signal])
      const answer = await this.deps.approve({ toolCallId: id, ...call, readsSecret: true }, stops)
      if (claim.signal.aborted) return deny(TWICE)
      // Its hook gave up (an hour unanswered) or the reply stopped: that's not your no.
      if (!answer.allow && signal.aborted) return deny('Stopped before anyone answered.')
      if (!answer.allow) {
        this.deps.denied.add(id)
        return deny(answer.reason ? `The user said no, and why: ${answer.reason}` : 'The user said no.')
      }
      // Looked at again after the yes, which may have taken a while.
      if (signal.aborted) return deny('Stopped.')
      if (this.others(id)) return deny(SECRET_BESIDE)
      this.approved.set(id, command)
      await this.secrets.show(id, this.secrets.namedBy(toolInput))
      if (claim.signal.aborted) {
        this.hide(id)
        return deny(TWICE)
      }
      // A call that never starts (Codex refused it, or the reply stopped) doesn't keep the file.
      this.timers.set(
        id,
        setTimeout(() => !this.started.has(id) && this.hide(id), START_WAIT),
      )
      return this.pass(id)
    } finally {
      this.asking = false
    }
  }

  /**
   * One of ours that names a secret, asked on its own card (our server's `ask`): the same checks as
   * a command's, and on a yes the file is there until the call ends. A refusal, or the answer.
   */
  async ours<T extends { allow: boolean }>(id: string, input: unknown, ask: () => Promise<T>): Promise<T | string> {
    if (this.asking || this.approved.size > 0) return SECRET_BUSY
    // A call the hook let go, by the id Codex gave both: one without would keep its file to the end.
    if (this.trusted && !this.passed.has(id)) return UNMATCHED
    if (this.others(id)) return SECRET_BESIDE
    this.asking = true
    try {
      const answer = await ask()
      if (!answer.allow) return answer
      if (this.others(id)) return SECRET_BESIDE
      this.approved.set(id, '')
      await this.secrets.show(id, this.secrets.namedBy(input))
      return answer
    } finally {
      this.asking = false
    }
  }

  /** The reply is over: every file goes. */
  close(): void {
    for (const timer of this.timers.values()) clearTimeout(timer)
    this.approved.clear()
    void this.secrets.clear()
  }

  /** A fork's command (`foreign`), on its card whatever your rules say: let go only on a yes. */
  private async forkAsks(id: string, command: string, signal: AbortSignal, claimed: AbortSignal): Promise<object> {
    const call = {
      toolName: 'shell',
      input: { command },
      summary: codexItemCall({ type: 'commandExecution', command }, this.deps.folder)!.summary,
    }
    const answer = await this.deps.approve({ toolCallId: id, ...call }, AbortSignal.any([signal, claimed]))
    if (claimed.aborted) return deny(TWICE)
    if (!answer.allow && signal.aborted) return deny('Stopped before anyone answered.')
    if (!answer.allow) {
      this.deps.denied.add(id)
      return deny(answer.reason ? `The user said no, and why: ${answer.reason}` : 'The user said no.')
    }
    this.forkAllowed.add(id)
    return this.pass(id)
  }

  private pass(id: string): object {
    this.passed.set(id, Date.now())
    return {}
  }

  /** Whether anything else could be running: a command, or a call let go that hasn't started yet. */
  private others(id: string): boolean {
    if (this.backgrounded) return true
    if ([...this.running].some((other) => other !== id)) return true
    const now = Date.now()
    return [...this.passed].some(([other, at]) => other !== id && !this.started.has(other) && now - at < START_WAIT)
  }

  private hide(id: string): void {
    clearTimeout(this.timers.get(id))
    this.timers.delete(id)
    if (!this.approved.delete(id)) return
    void this.secrets.hide(id)
  }

  /** Stops the reply and forgets its secrets: something got past the check. */
  private fail(why: string): void {
    this.close()
    this.deps.stop(why)
  }

  /** Whether Codex says (or soon said) its `event` hook is running for call `id`. */
  private announcedSoon(event: 'pre' | 'post', id: string, signal: AbortSignal): Promise<boolean> {
    const key = `${event}:${id}`
    if (this.announced.has(key)) return Promise.resolve(true)
    if (signal.aborted) return Promise.resolve(false)
    return new Promise((resolve) => {
      const waiters = this.waiting.get(key) ?? new Set<() => void>()
      this.waiting.set(key, waiters)
      const done = (yes: boolean): void => {
        clearTimeout(timer)
        waiters.delete(wake)
        if (waiters.size === 0) this.waiting.delete(key)
        signal.removeEventListener('abort', stopped)
        resolve(yes)
      }
      const wake = (): void => done(true)
      const stopped = (): void => done(false)
      const timer = setTimeout(() => done(false), ANNOUNCE_WAIT)
      waiters.add(wake)
      signal.addEventListener('abort', stopped, { once: true })
    })
  }
}
