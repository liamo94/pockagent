import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename } from 'node:path'
import { runShellCommand } from '@core/shell/shell-command'
import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

/** `!` commands (8.5): run only in a folder you've allowed, and stopped when their chip goes. */
export const shellApi = ({ state }: AppContext): ApiGroups['shell'] => {
  /** Commands running now, by the ID the UI gave each, so removing its chip can stop it. */
  const running = new Map<string, AbortController>()
  return {
    shell: async () => basename(process.env.SHELL || '/bin/zsh'),
    allowed: async () => state.commandFolders(),
    allow: async (folder, allowed) => state.allowCommands(folder, allowed),
    run: async (command, folder, id) => {
      const cwd = folder ?? homedir()
      // The UI asks first; this is the backstop, so nothing runs where you haven't said yes.
      if (!state.commandFolders().includes(cwd)) throw new Error(`Commands aren’t allowed in ${basename(cwd)} yet.`)
      if (!(await stat(cwd).catch(() => null))?.isDirectory()) throw new Error(`${basename(cwd)} isn’t there any more.`)
      const stop = new AbortController()
      running.set(id, stop)
      try {
        return await runShellCommand(command, cwd, { signal: stop.signal })
      } finally {
        running.delete(id)
      }
    },
    stop: async (id) => running.get(id)?.abort(),
  }
}
