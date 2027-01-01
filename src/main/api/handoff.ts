import { execFile } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { app, shell } from 'electron'
import { chatAsMarkdown } from '@core/chats/export'
import { findClaude } from '@core/ai/harness/claude-code/cli'
import type { ApiGroups } from '@shared/api'
import {
  handoffApp,
  handoffFallback,
  handoffName,
  handoffPrompt,
  handoffUrl,
  HANDOFF_APPS,
  type HandoffApp,
  type HandoffAppId,
} from '@shared/handoff'
import { messageText } from '@shared/message-parts'
import { commandTerminal, type TerminalId } from '@shared/terminals'
import type { AppContext } from '../app-context'
import { openInApps } from '../open-in'
import { platform } from '../platform'
import { editorCopies, HANDOFF } from './chats'

const run = promisify(execFile)

/** Whether an app handles `scheme://` links, which says it's installed. */
const handles = (scheme: string): boolean => !!app.getApplicationNameForProtocol(`${scheme}://`)

/** Where your login shell finds `name`, or null. Apps opened from Finder don't get your PATH. */
export async function findCommand(name: string): Promise<string | null> {
  try {
    const { stdout } = await run(process.env.SHELL || '/bin/zsh', ['-ilc', `command -v ${name}`], { timeout: 5000 })
    return stdout.trim().split('\n').pop()?.trim() || null
  } catch {
    return null
  }
}

/** How long where claude and codex are is kept: each look starts a login shell (0.3 s or more). */
const KEEP_MS = 60_000
let found: { at: number; paths: Promise<[string | null, string | null]> } | null = null

/** Where claude and codex are installed, looked up at most once a minute. */
function clis(): Promise<[string | null, string | null]> {
  if (!found || Date.now() - found.at >= KEEP_MS)
    found = { at: Date.now(), paths: Promise.all([findClaude(), findCommand('codex')]) }
  return found.paths
}

/** The command a terminal handoff runs: the CLI, found where you installed it. */
const cliCommand = async (app: HandoffApp): Promise<string | null> => (await clis())[app.cli === 'claude' ? 0 : 1]

/**
 * Continue on… (8.8). Each app gets the handoff the way it takes one (shared/handoff.ts): a link
 * with it typed in, or copied, with the app opened. Nothing is sent there until you send it.
 */
export const handoffApi = ({
  store,
  chats,
  providers,
  state,
  clipboard,
  settings,
}: AppContext): ApiGroups['handoff'] => {
  /** The terminal claude and codex open in: yours, from Settings (shared/terminals.ts). */
  const terminal = async (): Promise<TerminalId> =>
    commandTerminal(
      settings.settings.terminal,
      (await openInApps()).map((a) => a.id),
    )

  return {
    async apps() {
      const [[claude, codex], inTerminal] = await Promise.all([clis(), terminal()])
      const here: Record<HandoffAppId, boolean> = {
        'claude-code': handles('claude'),
        codex: handles('codex'),
        'claude-ai': true,
        chatgpt: true,
        't3-code': handles('t3code'),
        'terminal-claude': !!claude,
        'terminal-codex': !!codex,
      }
      const last = handoffApp(state.lastHandoff() ?? '')?.id
      const apps = HANDOFF_APPS.filter((a) => here[a.id]).map((a) => ({ id: a.id, name: handoffName(a, inTerminal) }))
      return [...apps.filter((a) => a.id === last), ...apps.filter((a) => a.id !== last)]
    },

    async send(chatId, appId, whole) {
      const target = handoffApp(appId)
      if (!target) throw new Error('pockagent doesn’t know that app.')
      const chat = await store.getChat(chatId)
      if (!chat) throw new Error('That chat no longer exists.')
      const messages = await store.listMessages(chatId)
      if (!messages.some((m) => m.role === 'user')) throw new Error('There’s nothing to hand on yet.')
      const folder = target.takesFolder ? chat.folder : null
      let prompt: string
      if (whole) {
        const { markdown } = await chatAsMarkdown(store, await providers.models(), chatId)
        if (target.readsFiles) {
          // Too long for a link, so the app reads it from a file, removed with the chat.
          const dir = join(editorCopies(chatId), HANDOFF)
          await mkdir(dir, { recursive: true })
          const file = join(dir, 'chat.md')
          await writeFile(file, markdown)
          prompt = handoffPrompt({ title: chat.title, file })
        } else prompt = handoffPrompt({ title: chat.title, whole: markdown })
      } else {
        const last = messages.findLast((m) => m.role === 'user')
        prompt = handoffPrompt({
          title: chat.title,
          summary: await chats.summarise(chatId),
          lastMessage: last ? messageText(last) : null,
        })
      }
      state.setLastHandoff(target.id)

      if (target.cli) {
        const inTerminal = await terminal()
        const name = handoffName(target, inTerminal)
        const command = await cliCommand(target)
        if (!command) throw new Error(`${name} needs the CLI installed.`)
        // Passed as the CLI's argument it would be sent at once, so it's copied for you to paste.
        await clipboard.writeText(prompt)
        await platform.openInTerminal(inTerminal, chat.folder ?? homedir(), command)
        return { copied: true, name }
      }
      const desktop = handles('claude')
      const url = handoffUrl(target.id, prompt, folder, desktop)
      if (url) {
        await shell.openExternal(url)
        return { copied: false, name: target.name }
      }
      await clipboard.writeText(prompt)
      const fallback = handoffFallback(target.id, folder, desktop)
      if (fallback) await shell.openExternal(fallback)
      return { copied: true, name: target.name }
    },
  }
}
