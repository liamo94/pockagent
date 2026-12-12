import { folderName, shortPath } from '@shared/folders'
import { commandName, commandText } from '@shared/shell-commands'
import { api } from './api'
import { addWhile } from './attach'
import { folderOf } from './folders'
import { useStore } from './store'

/**
 * `!` commands in the composer (8.5): `!git diff` runs in the chat's folder (your home folder
 * without one) and its output joins the draft as a chip, for the model to read with your question.
 * The first time in a folder asks you first (CommandConfirm.tsx); Settings → Privacy lists the
 * folders you've allowed.
 */

/** Settles the open "Run commands in …?" question. */
let answer: ((allowed: boolean) => void) | null = null

/** Asks whether commands may run in `folder`, resolving to your answer. Saying yes is remembered. */
function askToAllow(folder: string): Promise<boolean> {
  answer?.(false)
  useStore.getState().setCommandConfirm(folder)
  return new Promise((resolve) => {
    answer = resolve
  })
}

/** Your answer to the open question (CommandConfirm.tsx). */
export async function answerAllow(allowed: boolean): Promise<void> {
  const folder = useStore.getState().commandConfirm
  useStore.getState().setCommandConfirm(null)
  if (allowed && folder) await api.shell.allow(folder, true)
  answer?.(allowed)
  answer = null
}

/**
 * Runs `command` for a chat's draft (`to`, null for the new chat), once its folder is allowed, and
 * adds what it printed. Resolves to false if you didn't allow the folder, so nothing ran.
 */
export async function runInShell(command: string, to: string | null): Promise<boolean> {
  const folder = folderOf(to)
  const cwd = folder ?? useStore.getState().home
  if (!(await api.shell.allowed()).includes(cwd) && !(await askToAllow(cwd))) return false
  const name = commandName(command)
  const where = folder ? folderName(folder) : shortPath(cwd, useStore.getState().home)
  void addWhile(
    to,
    { kind: 'text', name, mediaType: 'text/plain', data: new Uint8Array() },
    'Running…',
    async ({ signal }) => {
      const id = crypto.randomUUID()
      signal.addEventListener('abort', () => void api.shell.stop(id), { once: true })
      const run = await api.shell.run(command, folder, id)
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
