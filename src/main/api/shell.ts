import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename } from 'node:path'
import { app } from 'electron'
import { chatFiles } from '@core/folders/worktrees'
import { preparerFor, worktreeEnv } from '@core/folders/worktree-setup'
import { runShellCommand } from '@core/shell/shell-command'
import { shortPath } from '@shared/folders'
import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

/** `!` commands (8.5): run only in a folder you've allowed, and stopped when their chip goes. */
export const shellApi = ({ state, chatWindow, store, worktrees }: AppContext): ApiGroups['shell'] => {
  /** The questions open now, by folder. */
  const asking = new Map<string, Promise<boolean>>()
  /**
   * Asks whether commands may run in `cwd`, remembering a yes: they run on your Mac with your
   * permissions, so they can change or delete files there as Terminal can.
   */
  const askToAllow = async (cwd: string): Promise<boolean> => {
    const where = shortPath(cwd, homedir())
    const shell = basename(process.env.SHELL || '/bin/zsh')
    const response = await chatWindow.messageBox({
      type: 'question',
      message: `Run commands in ${where}?`,
      detail:
        `What you type after ! runs in ${where}, in your login shell (${shell}), and what it prints is attached ` +
        'to your message. It can change or delete files there, as Terminal can. You’re asked once per folder; ' +
        'Settings → Privacy lists the folders you’ve allowed.',
      buttons: ['Allow and Run', 'Cancel'],
      defaultId: 0,
      cancelId: 1,
    })
    if (response !== 0) return false
    state.allowCommands(cwd, true)
    return true
  }
  /** Commands running now, by the ID the UI gave each, so removing its chip can stop it. */
  const running = new Map<string, AbortController>()
  // Each runs in a process group of its own, which would outlive the app.
  app.on('will-quit', () => running.forEach((stop) => stop.abort()))
  return {
    shell: async () => basename(process.env.SHELL || '/bin/zsh'),
    allowed: async () => state.commandFolders(),
    // Asked here rather than in the window, so nothing running there can allow a folder by itself.
    ask: async (folder) => {
      const cwd = folder ?? homedir()
      if (state.commandFolders().includes(cwd)) return true
      // One question per folder at a time: a second ! while it asks waits for the same answer.
      const open = asking.get(cwd) ?? askToAllow(cwd)
      asking.set(cwd, open)
      try {
        return await open
      } finally {
        asking.delete(cwd)
      }
    },
    forget: async (folder) => state.allowCommands(folder, false),
    run: async (command, folder, id, chatId) => {
      const allowed = folder ?? homedir()
      // The UI asks first; this is the backstop, so nothing runs where you haven't said yes.
      if (!state.commandFolders().includes(allowed))
        throw new Error(`Commands aren’t allowed in ${basename(allowed)} yet.`)
      // Kept before anything waits, so removing the chip meanwhile still stops it.
      const stop = new AbortController()
      running.set(id, stop)
      try {
        // In the chat's own worktree, when it has one: the folder's files there (15.1). Only for
        // the chat linked to the folder you allowed, so the worktree is as allowed as it is.
        const chat = chatId ? await store.getChat(chatId) : null
        const files =
          chat && folder && chat.folder === folder
            ? await chatFiles(
                chat,
                worktrees,
                (made) => store.updateChat(chat.id, { worktree: made }),
                preparerFor(chat, () => store.listProjects()),
              )
            : null
        const cwd = files?.folder ?? allowed
        // Its port and chat (15.1b), as the harness's commands get them.
        const env = chat && files?.tree ? worktreeEnv(chat.id, files.tree) : undefined
        if (!(await stat(cwd).catch(() => null))?.isDirectory())
          throw new Error(`${basename(cwd)} isn’t there any more.`)
        if (stop.signal.aborted) return { output: '', exitCode: null, timedOut: false, truncated: false }
        return await runShellCommand(command, cwd, { signal: stop.signal, ...(env && { env }) })
      } finally {
        running.delete(id)
      }
    },
    stop: async (id) => running.get(id)?.abort(),
  }
}
