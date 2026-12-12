import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename } from 'node:path'
import { app } from 'electron'
import { runShellCommand } from '@core/shell/shell-command'
import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

/** `!` commands (8.5): run only in a folder you've allowed, and stopped when their chip goes. */
export const shellApi = ({ state }: AppContext): ApiGroups['shell'] => {
  /** Commands running now, by the ID the UI gave each, so removing its chip can stop it. */
  const running = new Map<string, AbortController>()
  // Each runs in a process group of its own, which would outlive the app.
  app.on('will-quit', () => running.forEach((stop) => stop.abort()))
  return {
    shell: async () => basename(process.env.SHELL || '/bin/zsh'),
    allowed: async () => state.commandFolders(),
    allow: async (folder, allowed) => state.allowCommands(folder, allowed),
    run: async (command, folder, id) => {
      const cwd = folder ?? homedir()
      // The UI asks first; this is the backstop, so nothing runs where you haven't said yes.
      if (!state.commandFolders().includes(cwd)) throw new Error(`Commands aren’t allowed in ${basename(cwd)} yet.`)
      // Kept before anything waits, so removing the chip meanwhile still stops it.
      const stop = new AbortController()
      running.set(id, stop)
      try {
        if (!(await stat(cwd).catch(() => null))?.isDirectory())
          throw new Error(`${basename(cwd)} isn’t there any more.`)
        if (stop.signal.aborted) return { output: '', exitCode: null, timedOut: false, truncated: false }
        return await runShellCommand(command, cwd, { signal: stop.signal })
      } finally {
        running.delete(id)
      }
    },
    stop: async (id) => running.get(id)?.abort(),
  }
}
