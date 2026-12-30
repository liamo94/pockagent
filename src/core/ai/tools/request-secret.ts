import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmodSync, rmSync } from 'node:fs'
import { chmod, mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'
import { z } from 'zod'
import { REQUEST_SECRET_TOOL } from '@shared/secret-request'
import { defineTool, type Tool } from './tool'

/**
 * Asking you for a secret without the model seeing it. An agent publishing your app may need a
 * token or a one-time password that only you have. Pasted into the chat, it would go to the
 * provider with every later message, and stay in the chat. Instead the model calls request_secret,
 * you type it on a card, and pockagent keeps it in memory. The model gets a path, and names it in
 * the command that needs it: `npm publish --otp "$(cat <path>)"`. The value goes from the card to
 * the command, never into the model's context.
 *
 * The file is only there while a command you allowed runs. A call that names the path, the folder,
 * or comes while a secret's file is there for another call, asks you on its card, even in Full
 * access and even when your own Claude Code rules would let it go (`mustAsk`, through a hook that
 * runs before every call). Once you say yes, pockagent writes the file (`show`), and removes it as
 * the call ends (`hide`). Between commands there's no file at all, and while there is one, its
 * folder can't be listed (execute-only), so a wildcard, another chat or Codex finds nothing: only a
 * call that knows its random name can open it. What this can't stop (15.12 review): a program
 * left running by an earlier command (`nohup … &`) that learns the name, say from the
 * harness's own transcript, can open it while your command runs, and any program of yours can
 * read a command's arguments (`ps`) while it runs, so the model is told to pass it on standard
 * input, or to an option that reads a file, where it can. A reply with a secret runs no
 * command in the background, and one that ran a command in the background can't ask for one, since
 * that command could still be running when the file is there. Only Claude Code and Codex working in
 * a folder get the tool: they're the ones that run commands. See docs/concepts/tools.md.
 */

/**
 * Where the files go: the Mac's temporary folder for you, which only you can read, in a folder for
 * each running pockagent (by process ID and when it started, as a reused ID isn't the same
 * pockagent), so a second copy (a development one) clears only its own.
 */
export const SECRETS_DIR = join(tmpdir(), 'pockagent-secrets')
const STARTED = Math.round(performance.timeOrigin)
const OURS = join(SECRETS_DIR, `${process.pid}-${STARTED}`)
/** Our folder lets you open a file by name, but not list what's in it: wildcards find nothing. */
const UNLISTED = 0o300

/** The replies that have a secret's file there now, in any chat: while one does, every call asks. */
const showing = new Set<ReplySecrets>()

/** The folder as a call may name it: macOS's /var is /private/var, and either reaches it. */
const FOLDER_NAMES = SECRETS_DIR.startsWith('/var/') ? [SECRETS_DIR, `/private${SECRETS_DIR}`] : [SECRETS_DIR]

/** One reply's secrets: kept in memory, each on disk only while a call you allowed reads it. */
export class ReplySecrets {
  /** By the path each will be at. */
  private values = new Map<string, string>()
  /** The files there now, by the call reading them. */
  private shown = new Map<string, string[]>()
  private closed = false
  private backgrounded = false

  constructor(private dir = OURS) {}

  /** Keeps what you typed, and returns the path a command you allow will find it at. */
  give(value: string): string {
    const path = join(this.dir, `secret-${randomBytes(12).toString('hex')}`)
    if (!this.closed) this.values.set(path, value)
    return path
  }

  /** Whether `path` is one of this reply's. */
  has(path: string): boolean {
    return this.values.has(path)
  }

  /** Whether the reply has a secret, which no command may run in the background beside. */
  held(): boolean {
    return this.values.size > 0
  }

  /** A command went to run in the background in this reply: it can't ask for a secret now. */
  noteBackground(): void {
    this.backgrounded = true
  }

  /** Whether a command was run in the background in this reply, which could read a secret's file. */
  ranInBackground(): boolean {
    return this.backgrounded
  }

  /** The secrets a call names, by path, or by file name (`cd` to the folder, then `cat secret-…`). */
  namedBy(input: unknown): string[] {
    const text = JSON.stringify(input ?? '')
    return [...this.values.keys()].filter((path) => text.includes(basename(path)))
  }

  /** Whether a call names one of this reply's secrets, or the folder they're in. */
  names(input: unknown): boolean {
    const text = JSON.stringify(input ?? '')
    return FOLDER_NAMES.some((name) => text.includes(name)) || this.namedBy(input).length > 0
  }

  /**
   * Whether a call has to ask you, whatever the mode or your rules: it names a secret or the
   * folder, or comes while a secret's file is there for a call in any chat, which it could read.
   */
  mustAsk(input: unknown): boolean {
    return showing.size > 0 || this.names(input)
  }

  /** Writes the files a call you allowed reads (`toolUseId`), for as long as it runs. */
  async show(toolUseId: string, paths: string[]): Promise<void> {
    if (this.closed || paths.length === 0) return
    this.shown.set(toolUseId, paths)
    showing.add(this)
    await mkdir(SECRETS_DIR, { recursive: true, mode: 0o700 })
    await mkdir(this.dir, { recursive: true, mode: UNLISTED })
    await chmod(this.dir, UNLISTED)
    // No newline after it, so `$(cat path)` and `< path` give exactly what you typed.
    await Promise.all(paths.map((path) => writeFile(path, this.values.get(path) ?? '', { mode: 0o600 })))
    // The reply ended, or the call did (`hide`), while they were written: nothing will hide them
    // now, so they go (15.12 review), but one another running call still reads stays.
    if (this.closed) await remove(paths)
    else if (this.shown.get(toolUseId) !== paths) await remove(paths.filter((path) => !this.reading(path)))
  }

  /** Whether a call that's running reads the file at `path`. */
  private reading(path: string): boolean {
    return [...this.shown.values()].some((paths) => paths.includes(path))
  }

  /**
   * The call ended (its PostToolUse hook, or its result in the stream for one that never ran): its
   * files go, but one another running call still reads stays.
   */
  async hide(toolUseId: string): Promise<void> {
    const paths = this.shown.get(toolUseId)
    if (!paths) return
    this.shown.delete(toolUseId)
    if (this.shown.size === 0) showing.delete(this)
    await remove(paths.filter((path) => !this.reading(path)))
  }

  /** The reply is over: it forgets them, and any file still there goes. */
  async clear(): Promise<void> {
    this.closed = true
    // Every path it gave, not only those shown now: one written as its call was hidden goes too.
    const paths = [...this.values.keys()]
    this.shown.clear()
    showing.delete(this)
    this.values.clear()
    await remove(paths)
  }
}

const remove = (paths: string[]): Promise<unknown> =>
  Promise.all(paths.map((path) => rm(path, { force: true }).catch(() => {})))

/** A folder of ours, listable again so it can be removed, then removed. */
const removeFolder = async (dir: string): Promise<void> => {
  await chmod(dir, 0o700).catch(() => {})
  await rm(dir, { recursive: true, force: true }).catch(() => {})
}

/**
 * Whether the process with this ID is the pockagent that started at `started` (ms): running as you
 * (another user's isn't a pockagent of yours) and started then. macOS gives a crashed one's ID to
 * whatever starts next, so the ID alone isn't enough. `ps` says when it started, to the second.
 */
async function stillRunning(pid: number, started: number): Promise<boolean> {
  try {
    process.kill(pid, 0)
  } catch {
    return false
  }
  const { stdout } = await promisify(execFile)('ps', ['-o', 'lstart=', '-p', String(pid)]).catch(() => ({
    stdout: '',
  }))
  const at = Date.parse(stdout.trim())
  return Number.isFinite(at) && Math.abs(at - started) < 2000
}

/**
 * Removes what a pockagent left that ended mid-command (it crashed, or the Mac restarted): at
 * launch. A running one's folder stays.
 */
export async function sweepSecrets(dir = SECRETS_DIR, isRunning = stillRunning): Promise<void> {
  const folders = await readdir(dir).catch(() => [])
  await Promise.all(
    folders.map(async (name) => {
      const [, pid, started] = /^(\d+)-(\d+)$/.exec(name) ?? []
      if (pid && (await isRunning(Number(pid), Number(started)))) return
      await removeFolder(join(dir, name))
    }),
  )
}

/** Removes this pockagent's, as it quits: at once, since the app exits right after. */
export function clearSecretsNow(dir = OURS): void {
  try {
    chmodSync(dir, 0o700)
    rmSync(dir, { recursive: true, force: true })
  } catch {
    // Nothing to remove, or the Mac's own clean-up will.
  }
}

/**
 * The tool, for one reply's `secrets`. Its `file` is pockagent's to fill in, once you've given the
 * secret on its card (harness/claude-code/cli.ts); a call without one of this reply's wasn't answered.
 */
export function requestSecretTool(secrets: ReplySecrets): Tool {
  return defineTool({
    name: REQUEST_SECRET_TOOL,
    description:
      'Asks the user for a secret a command needs: an API token, a password, a one-time code. Use it instead ' +
      'of asking them to paste a secret into the chat, and before giving up on a command that needs one. ' +
      'The user types it on a card; you never see it. You get a path. Name that path in the command that needs ' +
      'the secret: once the user allows that command, the file is there, holding exactly the value (no ' +
      'newline), until the command ends. Give it on standard input (`gh auth login --with-token < <path>`) or to ' +
      'an option that reads a file (`--password-file <path>`) where the command takes one, since other programs ' +
      'can see a command’s arguments while it runs; only when there’s no other way, put it in an argument ' +
      '(`npm publish --otp "$(cat <path>)"`). It isn’t there at any other time, so name the ' +
      'path in each command that needs it rather than saving it in a variable or another file, and run that ' +
      'command in the foreground: while a secret is in your reply, nothing runs in the background. Never print or ' +
      'echo it, read it with a tool, write it into a file, a commit, a log or your reply, or pass it to another ' +
      'tool. The secret is forgotten when your reply ends, so ask again in a later reply. If the user skips the ' +
      'card, don’t ask for the secret another way.',
    forPeople: { title: 'Ask for a secret', about: 'Asks you for a token or password on a card it can’t read' },
    inputSchema: z.object({
      label: z.string().describe('What it is, a few words: "npm one-time password", "GitHub token".'),
      reason: z.string().describe('Why you need it, for the card: "to publish 1.2.0 to npm".'),
      file: z.string().optional().describe('Leave out: pockagent fills it in.'),
    }),
    // It's a question only you can answer: it always asks, as Claude Code's questions do.
    needsApproval: true,
    describe: (input: { label: string }) => `Ask you for ${input.label}`,
    execute: async ({ label, file }: { label: string; reason: string; file?: string }) => {
      if (!file || !secrets.has(file)) throw new Error('The user didn’t give it.')
      return (
        `The user gave ${label}. Name ${file} in the command that needs it, as < ${file} where it can, or as ` +
        `"$(cat ${file})" when it takes it no other way. ` +
        'The file is there only while a command the user allowed runs, and the secret is forgotten when this ' +
        'reply ends. Never print it.'
      )
    },
  })
}

/**
 * What to do with your answer to a request_secret call: its input with the path to run with, or
 * why not. `given` is what you typed on the card; undefined when the call was answered without it
 * (a yes from somewhere that has no field to type it in).
 */
export function secretAnswer(
  input: Record<string, unknown>,
  given: string | undefined,
  secrets: ReplySecrets,
): { input: Record<string, unknown> } | { refused: string } {
  if (!given) return { refused: 'The user didn’t give it. Don’t ask for it another way.' }
  return { input: { ...input, file: secrets.give(given) } }
}
