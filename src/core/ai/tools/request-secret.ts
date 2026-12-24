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
 * you type it on a card, and pockagent writes it to a file only you can read. The model gets the
 * file's path, and reads the file inside the command that needs it: `npm publish --otp "$(cat
 * <path>)"`. The value goes from the card to the command, never into the model's context.
 *
 * The model could still run `cat <path>` on its own and read the value, so a call that names the
 * file always asks you on its card, even in Full access (`namesSecret`), and the file goes when
 * the reply ends. Only Claude Code working in a folder gets the tool: it's the one that runs
 * commands. See docs/concepts/tools.md.
 */

/**
 * Where the files go: the Mac's temporary folder for you, which only you can read, in a folder for
 * each running pockagent (by process ID), so a second copy (a development one) clears only its own.
 */
const FOLDER_NAME = 'pockagent-secrets'
export const SECRETS_DIR = join(tmpdir(), FOLDER_NAME)
const OURS = join(SECRETS_DIR, String(process.pid))

/** One reply's secrets, each in its own file, all removed when the reply ends. */
export class SecretFiles {
  private paths = new Set<string>()

  constructor(private dir = OURS) {}

  /** Writes `value` to a new file only you can read, and returns its path. */
  async keep(value: string): Promise<string> {
    await mkdir(this.dir, { recursive: true, mode: 0o700 })
    const path = join(this.dir, `secret-${randomBytes(12).toString('hex')}`)
    // No newline after it, so `$(cat path)` and `< path` give exactly what you typed.
    await writeFile(path, value, { mode: 0o600, flag: 'wx' })
    this.paths.add(path)
    return path
  }

  /**
   * Whether a call's input names one of the files (a command that reads it, say), or the folder
   * they're in, which a wildcard in a path could read another chat's from.
   */
  namesSecret(input: unknown): boolean {
    const text = JSON.stringify(input ?? '')
    return text.includes(FOLDER_NAME) || [...this.paths].some((path) => text.includes(path))
  }

  /** Removes them all. */
  async clear(): Promise<void> {
    const paths = [...this.paths]
    this.paths.clear()
    await Promise.all(paths.map((path) => rm(path, { force: true }).catch(() => {})))
  }
}

/** Whether a process with this ID is running. */
const running = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM: it's running, as someone else.
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/**
 * Removes those left by a pockagent that ended mid-reply (it crashed, or the Mac restarted): at
 * launch. Those of one still running stay.
 */
export async function sweepSecrets(dir = SECRETS_DIR, isRunning = running): Promise<void> {
  const folders = await readdir(dir).catch(() => [])
  await Promise.all(
    folders
      .filter((name) => !/^\d+$/.test(name) || !isRunning(Number(name)))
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
 * The tool. Its `file` is pockagent's to fill in, once you've given the secret on its card
 * (harness/claude-code/cli.ts); a call that comes without one wasn't answered.
 */
export function requestSecretTool(): Tool {
  return defineTool({
    name: REQUEST_SECRET_TOOL,
    description:
      'Asks the user for a secret a command needs: an API token, a password, a one-time code. Use it instead ' +
      'of asking them to paste a secret into the chat, and before giving up on a command that needs one. ' +
      'The user types it on a card; you never see it. You get the path of a file holding exactly the value ' +
      '(no newline). Use the file only inside the command that needs it, such as `npm publish --otp ' +
      '"$(cat <path>)"`, `gh auth login --with-token < <path>`, or `TOKEN="$(cat <path>)" ./publish.sh`. ' +
      'Never print, echo, copy or cat the file on its own, write its value into another file, a commit, a ' +
      'log or your reply, or pass it to another tool. Each command that names the file asks the user first. ' +
      'The file is deleted when your reply ends, so ask again in a later reply. If the user skips the card, ' +
      'don’t ask for the secret another way.',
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
      if (!file?.startsWith(SECRETS_DIR)) throw new Error('The user didn’t give it.')
      return (
        `The user gave ${label}. It's in ${file}, without a newline. Read it only inside the command that ` +
        `needs it, as "$(cat ${file})" or < ${file}; never print it. The file is deleted when this reply ends.`
      )
    },
  })
}

/**
 * What to do with your answer to a request_secret call: its input with the file to run with, or why
 * not. `given` is what you typed on the card; undefined when the call was answered without it (a
 * yes from somewhere that has no field to type it in).
 */
export async function secretAnswer(
  input: Record<string, unknown>,
  given: string | undefined,
  files: SecretFiles,
): Promise<{ input: Record<string, unknown> } | { refused: string }> {
  if (!given) return { refused: 'The user didn’t give it. Don’t ask for it another way.' }
  return { input: { ...input, file: await files.keep(given) } }
}
