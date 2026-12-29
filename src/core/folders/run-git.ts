import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)

/**
 * Running git for what's safe to remove, the Worktrees… list and Branches… (15.2 to 15.4). They read
 * other tools' worktrees, where an agent may be running git right now, so a read never takes the
 * index lock (`GIT_OPTIONAL_LOCKS=0`: `git status` otherwise rewrites the index, and an agent's
 * `git commit` at that moment fails on `index.lock`), never starts a file-watching daemon in each
 * one (`core.fsmonitor`), and never waits on a password prompt. A failure says git's own last
 * error line.
 */
export async function runGit(cwd: string, args: string[], timeout = 30_000): Promise<string> {
  try {
    const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' }
    return (
      await run('git', ['-c', 'core.fsmonitor=false', ...args], { cwd, timeout, env, maxBuffer: 64 * 1024 * 1024 })
    ).stdout.trim()
  } catch (error) {
    const said = (error as { stderr?: string }).stderr?.trim()
    const line = said?.split('\n').find((l) => /^(error|fatal):/.test(l)) ?? said?.split('\n').at(-1)
    // The command's name, past any `-c name=value` before it.
    const command = args.find((arg, i) => !arg.startsWith('-') && args[i - 1] !== '-c') ?? 'git'
    throw new Error(line ? `git ${command}: ${line.replace(/^(error|fatal):\s*/, '')}` : `git ${command} failed.`, {
      cause: error,
    })
  }
}

/** `map` with at most `limit` at once, the answers in `items`' order. */
export async function mapLimited<T, R>(
  items: T[],
  limit: number,
  map: (item: T, i: number) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length)
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++
      out[i] = await map(items[i]!, i)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}
