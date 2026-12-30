import { execFile } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

/**
 * A fork's code (15.11) runs none of the repo's git hooks when pockagent runs git there: a hook
 * your repo installed (lefthook, husky 4) reads its config from the checkout it runs in, which is
 * the fork's, and husky 5's relative `core.hooksPath` runs the hooks the fork committed
 * (end-of-phase review of Phase 15). Its worktree is marked in its own git folder, which only that
 * worktree has, so every git command here can tell.
 */
const FOREIGN_MARK = 'pockagent-foreign'
/** git with no hooks, whatever the repo or `core.hooksPath` says. */
export const NO_HOOKS = ['-c', 'core.hooksPath=/dev/null']

/** The git folder of the worktree `path` is in (`<repo>/.git/worktrees/<name>`), or null for none. */
export function worktreeGitDir(path: string): string | null {
  for (let dir = resolve(path); ; dir = dirname(dir)) {
    const dotGit = join(dir, '.git')
    const kind = (() => {
      try {
        return statSync(dotGit).isFile() ? 'file' : 'folder'
      } catch {
        return null
      }
    })()
    // A main checkout, whose `.git` is a folder: never a fork's here.
    if (kind === 'folder') return null
    if (kind === 'file') {
      const at = readFileSync(dotGit, 'utf8')
        .match(/^gitdir: (.+)$/m)?.[1]
        ?.trim()
      return at ? resolve(dir, at) : null
    }
    if (dirname(dir) === dir) return null
  }
}

/** Whether `path` is in a worktree holding a fork's code. */
export function inForeignTree(path: string): boolean {
  const dir = worktreeGitDir(path)
  return !!dir && existsSync(join(dir, FOREIGN_MARK))
}

/** Marks the worktree at `top` as a fork's code: git run there from now on runs no hooks. */
export async function markForeign(top: string): Promise<void> {
  const dir = worktreeGitDir(top)
  if (dir) await writeFile(join(dir, FOREIGN_MARK), 'A fork’s code: pockagent runs git here without hooks.\n')
}

/** What goes before a git command run in `cwd`: no hooks in a fork's code. */
export const hooksIn = (cwd: string): string[] => (inForeignTree(cwd) ? NO_HOOKS : [])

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
    // English, whatever the locale, since some of what git says is read (end-of-phase review).
    const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' }
    return (
      await run('git', ['-c', 'core.fsmonitor=false', ...hooksIn(cwd), ...args], {
        cwd,
        timeout,
        env,
        maxBuffer: 64 * 1024 * 1024,
      })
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

let version: Promise<[number, number] | null> | null = null

/** git's version, read once: `[2, 39]`, or null when it doesn't say. */
export function gitVersion(): Promise<[number, number] | null> {
  version ??= runGit(homedir(), ['--version']).then(
    (said) => {
      const [, major, minor] = said.match(/git version (\d+)\.(\d+)/) ?? []
      return major && minor ? [Number(major), Number(minor)] : null
    },
    () => null,
  )
  return version
}

/**
 * Refuses `what` on a git older than `major.minor`, saying so plainly, rather than git's "unknown
 * option" halfway (end-of-phase review of Phase 15): Update branch's rebase needs 2.38
 * (`--no-update-refs`), bringing changes back 2.40 (`merge-tree --merge-base`). Xcode 16's command
 * line tools have 2.39.
 */
export async function needsGit(major: number, minor: number, what: string): Promise<void> {
  const have = await gitVersion()
  if (!have || have[0] > major || (have[0] === major && have[1] >= minor)) return
  throw new Error(
    `${what} needs git ${major}.${minor} or newer, and this Mac’s is ${have.join('.')}. Install a newer one (Homebrew’s, say) and try again.`,
  )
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
