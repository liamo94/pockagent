import { spawn } from 'node:child_process'

/**
 * `!` commands (8.5): `!git diff` in the composer runs in the chat's folder, in your login shell,
 * the way Claude Code's bash mode does, and what it prints is attached for the model to read. It
 * runs on your Mac with your permissions, so main only runs one in a folder you've allowed
 * (AppState), and it stops after a while or when you remove its chip.
 */

export interface ShellResult {
  /** What it printed, stdout and stderr together as they came, without colours. */
  output: string
  /** Its exit code, or null when it was stopped (timed out, or you removed its chip). */
  exitCode: number | null
  timedOut: boolean
  /** Part of the output was left out: it printed more than `maxChars`. */
  truncated: boolean
}

export interface ShellOptions {
  /** Your login shell. Its profile sets PATH, so `git`, `pnpm` and the rest are found. */
  shell?: string
  timeoutMs?: number
  /** The most output kept. Past it, the start and the end stay (a build's errors are at the end). */
  maxChars?: number
  /** Stops it, as removing its chip does. */
  signal?: AbortSignal
  /** More environment, over yours: a chat's worktree's `PORT` and `POCKAGENT_CHAT_ID` (15.1b). */
  env?: Record<string, string>
}

export const SHELL_TIMEOUT_MS = 30_000
export const MAX_OUTPUT_CHARS = 60_000
/** Past this much output it's stopped, rather than held in memory. */
const MAX_HELD_CHARS = 4_000_000

/**
 * Colours, cursor moves, titles and character set switches, which a terminal draws and a model
 * would only read as noise.
 */
// eslint-disable-next-line no-control-regex -- they start with the escape character.
const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b[()][\dA-Za-z]|\x1b[=>78DEHM]/g

/** Runs `command` in `cwd` in your login shell, and resolves to what it printed and how it ended. */
export function runShellCommand(
  command: string,
  cwd: string,
  {
    shell = process.env.SHELL || '/bin/zsh',
    timeoutMs = SHELL_TIMEOUT_MS,
    maxChars = MAX_OUTPUT_CHARS,
    signal,
    env,
  }: ShellOptions = {},
): Promise<ShellResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(shell, ['-l', '-c', command], {
      cwd,
      // Its own process group, so stopping it stops what it started too (`npm run` and its children).
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      // No pager to wait on, and no colours to strip.
      env: { ...process.env, ...env, PAGER: 'cat', GIT_PAGER: 'cat', NO_COLOR: '1', FORCE_COLOR: '0', TERM: 'dumb' },
    })
    let output = ''
    let timedOut = false
    let stopped = false
    // The whole group, even once the shell has gone: `npm run dev &` outlives it, holding its output
    // open, so the run would never end.
    const stop = (): void => {
      if (stopped) return
      stopped = true
      const kill = (sig: NodeJS.Signals): void => {
        try {
          process.kill(-child.pid!, sig)
        } catch {
          // Already gone.
        }
      }
      kill('SIGTERM')
      setTimeout(() => kill('SIGKILL'), 1000).unref()
    }
    const take = (chunk: string): void => {
      output += chunk
      if (output.length > MAX_HELD_CHARS) stop()
    }
    // As text, so a character split between two chunks comes out whole.
    child.stdout.setEncoding('utf8').on('data', take)
    child.stderr.setEncoding('utf8').on('data', take)
    const timer = setTimeout(() => {
      timedOut = true
      stop()
    }, timeoutMs)
    if (signal?.aborted) stop()
    else signal?.addEventListener('abort', stop, { once: true })
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
      const clean = output.replace(ANSI, '').replace(/\r\n?/g, '\n').trimEnd()
      resolve({ ...keepEnds(clean, maxChars), exitCode: stopped ? null : code, timedOut })
    })
  })
}

/** Output cut to `max` characters: two thirds from the start, a third from the end, a note between. */
export function keepEnds(output: string, max: number): { output: string; truncated: boolean } {
  if (output.length <= max) return { output, truncated: false }
  const head = Math.floor((max * 2) / 3)
  const tail = max - head
  const left = output.length - head - tail
  return {
    output: `${output.slice(0, head)}\n\n[… ${left.toLocaleString()} characters left out …]\n\n${output.slice(-tail)}`,
    truncated: true,
  }
}
