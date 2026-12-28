import { folderName, shortPath } from '@shared/folders'
import { commandName, commandText } from '@shared/shell-commands'
import { projectOf } from '@shared/projects'
import { inOwnWorktree } from '@shared/worktrees'
import { api } from './api'
import { addWhile } from './attach'
import { folderOf } from './folders'
import { useStore } from './store'

/**
 * `!` commands in the composer (8.5): `!git diff` runs in the chat's folder (your home folder
 * without one) and its output joins the draft as a chip, for the model to read with your question.
 * The first time in a folder asks you first, in main's own dialog (`shell.ask`); Settings → Privacy
 * lists the folders you've allowed.
 */

/**
 * Runs `command` for a chat's draft (`to`, null for the new chat), once its folder is allowed, and
 * adds what it printed. Resolves to false if you didn't allow the folder, so nothing ran.
 */
export async function runInShell(command: string, to: string | null): Promise<boolean> {
  const folder = folderOf(to)
  const cwd = folder ?? useStore.getState().home
  if (!(await api.shell.allowed()).includes(cwd) && !(await api.shell.ask(folder))) return false
  const name = commandName(command)
  // In the chat's own worktree, when it has one or wants one (15.1): main runs it there.
  const chat = to ? useStore.getState().chats.find((c) => c.id === to) : null
  const place = folder ? folderName(folder) : shortPath(cwd, useStore.getState().home)
  // A new chat's, before it's sent, runs in the project: its worktree comes with the chat (15.1c).
  const later = !to && !!folder && !!projectOf(folder, useStore.getState().projects)?.worktrees.own
  const where =
    chat && inOwnWorktree(chat)
      ? `${place}, in this chat’s own worktree`
      : later
        ? `${place}, in the project itself: this chat’s own worktree is made when it’s sent`
        : place
  void addWhile(
    to,
    { kind: 'text', name, mediaType: 'text/plain', data: new Uint8Array() },
    'Running…',
    async ({ signal }) => {
      const id = crypto.randomUUID()
      signal.addEventListener('abort', () => void api.shell.stop(id), { once: true })
      const run = await api.shell.run(command, folder, id, to)
      if (signal.aborted) throw new Error('Stopped.')
      return {
        kind: 'text',
        name,
        mediaType: 'text/plain',
        data: new TextEncoder().encode(commandText(command, where, run)),
      }
    },
  )
  return true
}
