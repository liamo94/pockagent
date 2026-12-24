import { randomBytes } from 'node:crypto'
import { rmSync } from 'node:fs'
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
 * the call ends (`hide`). Between commands there's no file at all, so a wildcard or another chat
 * finds nothing. Only Claude Code working in a folder gets the tool: it's the one that runs
 * commands. See docs/concepts/tools.md.
 */

/**
 * Where the files go: the Mac's temporary folder for you, which only you can read, in a folder for
 * each running pockagent (by process ID), so a second copy (a development one) clears only its own.
 */
export const SECRETS_DIR = join(tmpdir(), 'pockagent-secrets')
const OURS = join(SECRETS_DIR, String(process.pid))

/** The folder as a call may name it: macOS's /var is /private/var, and either reaches it. */
const FOLDER_NAMES = SECRETS_DIR.startsWith('/var/') ? [SECRETS_DIR, `/private${SECRETS_DIR}`] : [SECRETS_DIR]

/** One reply's secrets: kept in memory, each on disk only while a call you allowed reads it. */
export class ReplySecrets {
  /** By the path each will be at. */
  private values = new Map<string, string>()
  /** The files there now, by the call reading them. */
  private shown = new Map<string, string[]>()
  private closed = false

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

  /** The secrets a call names, by path. */
  namedBy(input: unknown): string[] {
    const text = JSON.stringify(input ?? '')
    return [...this.values.keys()].filter((path) => text.includes(path))
  }

  /**
   * Whether a call has to ask you, whatever the mode or your rules: it names a secret's path or
   * the folder, or comes while a secret's file is there for another call, which it could read.
   */
  mustAsk(input: unknown): boolean {
    if (this.shown.size > 0) return true
    const text = JSON.stringify(input ?? '')
    return FOLDER_NAMES.some((name) => text.includes(name)) || this.namedBy(input).length > 0
  }

  /** Writes the files a call you allowed reads (`toolUseId`), for as long as it runs. */
  async show(toolUseId: string, paths: string[]): Promise<void> {
    if (this.closed || paths.length === 0) return
    this.shown.set(toolUseId, paths)
    await mkdir(this.dir, { recursive: true, mode: 0o700 })
    // No newline after it, so `$(cat path)` and `< path` give exactly what you typed.
    await Promise.all(paths.map((path) => writeFile(path, this.values.get(path) ?? '', { mode: 0o600 })))
    // The reply ended while they were written: nothing will hide them, so they go now.
    if (this.closed) await remove(paths)
  }

  /** The call ended: its files go, but one another running call still reads stays. */
  async hide(toolUseId: string): Promise<void> {
    const paths = this.shown.get(toolUseId)
    if (!paths) return
    this.shown.delete(toolUseId)
    const still = new Set([...this.shown.values()].flat())
    await remove(paths.filter((path) => !still.has(path)))
  }

  /** The reply is over: it forgets them, and any file still there goes. */
  async clear(): Promise<void> {
    this.closed = true
    const paths = [...this.shown.values()].flat()
    this.shown.clear()
    this.values.clear()
    await remove(paths)
  }
}

const remove = (paths: string[]): Promise<unknown> =>
  Promise.all(paths.map((path) => rm(path, { force: true }).catch(() => {})))

/**
 * Whether a process with this ID is running as you. Another user's (EPERM) isn't a pockagent of
 * yours: macOS gives a crashed one's ID to whatever starts next, a system service as often as not.
 */
const running = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/**
 * Removes what a pockagent left that ended mid-command (it crashed, or the Mac restarted): at
 * launch. A running one's folder stays.
 */
export async function sweepSecrets(dir = SECRETS_DIR, isRunning = running): Promise<void> {
  const folders = await readdir(dir).catch(() => [])
  await Promise.all(
    folders
      .filter((name) => !/^\d+$/.test(name) || Number(name) === process.pid || !isRunning(Number(name)))
      .map((name) => rm(join(dir, name), { recursive: true, force: true }).catch(() => {})),
  )
}

/** Removes this pockagent's, as it quits: at once, since the app exits right after. */
export function clearSecretsNow(dir = OURS): void {
  try {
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
      'the secret, such as `npm publish --otp "$(cat <path>)"`, `gh auth login --with-token < <path>`, or ' +
      '`TOKEN="$(cat <path>)" ./publish.sh`: once the user allows that command, the file is there, holding ' +
      'exactly the value (no newline), until the command ends. It isn’t there at any other time, so name the ' +
      'path in each command that needs it rather than saving it in a variable or another file. Never print or ' +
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
        `The user gave ${label}. Name ${file} in the command that needs it, as "$(cat ${file})" or < ${file}. ` +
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
