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
  handoffPrompt,
  handoffUrl,
  HANDOFF_APPS,
  type HandoffAppId,
} from '@shared/handoff'
import { messageText } from '@shared/message-parts'
import type { AppContext } from '../app-context'
import { platform } from '../platform'
import { editorCopies, HANDOFF } from './chats'

const run = promisify(execFile)
const GHOSTTY = 'com.mitchellh.ghostty'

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

/** The command a Ghostty handoff runs: the CLI, found where you installed it. */
const ghosttyCommand = (id: HandoffAppId): Promise<string | null> =>
  id === 'ghostty-claude' ? findClaude() : findCommand('codex')

/**
 * Continue on… (8.8). Each app gets the handoff the way it takes one (shared/handoff.ts): a link
 * with it typed in, or copied, with the app opened. Nothing is sent there until you send it.
 */
export const handoffApi = ({ store, chats, providers, state, clipboard }: AppContext): ApiGroups['handoff'] => ({
  async apps() {
    const ghostty = !!(await platform.appPath(GHOSTTY))
    const [claude, codex] = ghostty ? await Promise.all([findClaude(), findCommand('codex')]) : [null, null]
    const here: Record<HandoffAppId, boolean> = {
      'claude-code': handles('claude'),
      codex: handles('codex'),
      'claude-ai': true,
      chatgpt: true,
      't3-code': handles('t3code'),
      'ghostty-claude': !!claude,
      'ghostty-codex': !!codex,
    }
    const last = state.lastHandoff()
    const ids = HANDOFF_APPS.map((a) => a.id).filter((id) => here[id])
    return [...ids.filter((id) => id === last), ...ids.filter((id) => id !== last)]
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
    state.setLastHandoff(appId)

    if (appId === 'ghostty-claude' || appId === 'ghostty-codex') {
      const command = await ghosttyCommand(appId)
      if (!command) throw new Error(`${target.name} needs the CLI installed.`)
      // Passed as the CLI's argument it would be sent at once, so it's copied for you to paste.
      await clipboard.writeText(prompt)
      await platform.openInGhostty(chat.folder ?? homedir(), command)
      return { copied: true }
    }
    const desktop = handles('claude')
    const url = handoffUrl(appId, prompt, folder, desktop)
    if (url) {
      await shell.openExternal(url)
      return { copied: false }
    }
    await clipboard.writeText(prompt)
    const fallback = handoffFallback(appId, folder, desktop)
    if (fallback) await shell.openExternal(fallback)
    return { copied: true }
  },
})
