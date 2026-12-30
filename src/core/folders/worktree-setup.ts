import { cp, stat } from 'node:fs/promises'
import { createServer } from 'node:net'
import { isAbsolute, join, normalize, relative, sep } from 'node:path'
import { projectOf } from '@shared/projects'
import type { Chat, ChatWorktree, Project, WorktreeSetup } from '@shared/types'
import { keepEnds, runShellCommand, type ShellOptions, type ShellResult } from '../shell/shell-command'

/**
 * Setting up a chat's new worktree (15.1b). A fresh checkout has what git has and nothing else: no
 * `node_modules`, no `.env`, no build. The project can name files to copy in and a command to run
 * (`pnpm install --frozen-lockfile`), and every worktree gets a port of its own, so several chats
 * on one project can each run a dev server.
 */

/** How long the setup command may run: an install on a slow network takes minutes. */
export const SETUP_TIMEOUT_MS = 10 * 60_000
/** How much of what it printed is kept with the worktree: the end, where an error is. */
const SETUP_OUTPUT_CHARS = 2_000

type Run = (command: string, cwd: string, options: ShellOptions) => Promise<ShellResult>

/** A port nothing is listening on now, from the system. */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number }
      server.close(() => resolve(port))
    })
  })
}

/**
 * Git with no hooks, for the commands of a chat in a fork's code (15.11): its `git commit` runs
 * none the fork committed or your repo's hooks would read from it (end-of-phase review of Phase
 * 15). Config from the environment, which every git the commands start reads.
 */
const NO_HOOKS_ENV = { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.hooksPath', GIT_CONFIG_VALUE_0: '/dev/null' }

/** What a chat's commands get in a worktree: its port, which chat it is, and no hooks in a fork's. */
export function worktreeEnv(chatId: string, tree: Pick<ChatWorktree, 'port' | 'foreign'>): Record<string, string> {
  return {
    POCKAGENT_CHAT_ID: chatId.slice(0, 8),
    ...(tree.port && { PORT: String(tree.port) }),
    ...(tree.foreign && NO_HOOKS_ENV),
  }
}

/**
 * A path from the project's settings, if it stays inside the project: `.env` or `config/local.json`,
 * never `/etc/hosts` or `../other`. Null for one that doesn't.
 */
export function insidePath(typed: string): string | null {
  const path = normalize(typed.trim()).replace(/\/+$/, '')
  if (!path || path === '.' || isAbsolute(path) || path === '..' || path.startsWith(`..${sep}`)) return null
  return path
}

/**
 * Sets up `tree`, just made for chat `chatId` in `project`: copies the files it names from the
 * project into the same place in the worktree (never over one that's there), then runs its command
 * at the project's folder in the worktree. Null when the project asks for neither. A command that
 * fails doesn't undo the worktree: the chat works there anyway, and is told it failed.
 */
export async function setUpWorktree(
  tree: ChatWorktree,
  chatId: string,
  project: Pick<Project, 'folder' | 'worktrees'>,
  run: Run = runShellCommand,
): Promise<WorktreeSetup | null> {
  const { copy, setup } = project.worktrees
  const command = setup.trim()
  if (!copy.length && !command) return null
  // The project's folder inside the worktree: the same place below the repo's top.
  const here = join(tree.top, relative(tree.repo, project.folder))
  const copied: string[] = []
  const missing: string[] = []
  for (const typed of copy) {
    const path = insidePath(typed)
    if (!path) {
      missing.push(typed)
      continue
    }
    const from = join(project.folder, path)
    const to = join(here, path)
    if (!(await stat(from).catch(() => null))) {
      missing.push(path)
      continue
    }
    if (await stat(to).catch(() => null)) continue
    await cp(from, to, { recursive: true, force: false, errorOnExist: false, verbatimSymlinks: true })
    copied.push(path)
  }
  if (!command) return { copied, missing }
  const result = await run(command, here, { timeoutMs: SETUP_TIMEOUT_MS, env: worktreeEnv(chatId, tree) }).catch(
    (error: Error) => ({ output: error.message, exitCode: null, timedOut: false, truncated: false }),
  )
  const tail = keepEnds(result.output, SETUP_OUTPUT_CHARS).output
  return { copied, missing, command, exitCode: result.exitCode, timedOut: result.timedOut, output: tail }
}

/**
 * Gets a new worktree ready before its chat works there: a port of its own, and the setup its
 * project asks for (`setUpWorktree`), kept with the worktree so the chat can say what was done.
 */
export async function prepareWorktree(
  tree: ChatWorktree,
  chatId: string,
  project: Pick<Project, 'folder' | 'worktrees'> | null,
  run: Run = runShellCommand,
): Promise<ChatWorktree> {
  const port = await freePort().catch(() => undefined)
  const ready = { ...tree, ...(port && { port }) }
  const setup = project ? await setUpWorktree(ready, chatId, project, run) : null
  return { ...ready, ...(setup && { setup }), readyAt: Date.now() }
}

/**
 * `prepareWorktree` for `chat`, its project looked up when its worktree is made. A fork's code
 * (`foreign`, 15.11) is left as it is: no files copied in, no setup command, no port.
 */
export const preparerFor =
  (chat: Pick<Chat, 'id' | 'folder'>, listProjects: () => Promise<Project[]>, run: Run = runShellCommand) =>
  async (tree: ChatWorktree): Promise<ChatWorktree> =>
    tree.foreign ? tree : prepareWorktree(tree, chat.id, projectOf(chat.folder, await listProjects()), run)
