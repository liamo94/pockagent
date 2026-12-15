import { execFile } from 'node:child_process'
import { z } from 'zod'
import { isLocalAddress, LOCAL_ONLY } from '@shared/local-only'
import { isWebUrl, siteOf } from '@shared/pages'
import { defineTool, type Tool } from './tool'

/**
 * Opening a link or an app on the Mac (9.10). A link opened in your browser can carry the chat out
 * in its address (`https://example.com/?q=<what you said>`), so it asks first, per site, as
 * fetch_page does (9.4); an app asks once per app in a chat. Neither returns anything from outside:
 * the model only hears that it opened. See docs/concepts/tools.md.
 */

/** Opens an app by name; rejects with why when macOS can't. Injected in tests. */
export type OpenApp = (name: string) => Promise<void>

const openApp: OpenApp = (name) =>
  new Promise((done, fail) => {
    execFile('/usr/bin/open', ['-a', name], { timeout: 15_000 }, (error, _stdout, stderr) => {
      if (!error) return done()
      fail(
        new Error(
          /Unable to find application/.test(stderr)
            ? `There’s no app called “${name}” on this Mac.`
            : stderr.trim() || error.message,
        ),
      )
    })
  })

/** An app's name as `open -a` takes it: words, not a path or flags. */
const APP_NAME = /^[\p{L}\p{N}][\p{L}\p{N} .&'+()-]*$/u

export function openTools(deps: {
  /** Opens a link in your default browser: Electron's `shell.openExternal`, in tests a fake. */
  openLink: (url: string) => Promise<void>
  openApp?: OpenApp
  /** Whether local-only mode is on (7.6): then only links on your own network. */
  localOnly: () => boolean
}): Tool[] {
  const checkLink = (url: string): void => {
    if (!isWebUrl(url)) throw new Error('Only full http and https links can be opened.')
    if (deps.localOnly() && !isLocalAddress(url))
      throw new Error(`${LOCAL_ONLY}, so links on the internet can't be opened.`)
  }
  const checkApp = (name: string): string => {
    const trimmed = name.trim().replace(/\.app$/i, '')
    if (!APP_NAME.test(trimmed)) throw new Error('Give the app’s name, like “Notes” or “Visual Studio Code”.')
    return trimmed
  }
  const link = defineTool({
    name: 'open_link',
    forPeople: { title: 'Open links', about: 'A model opens a web page in your browser, for you to look at' },
    description:
      'Opens a web link in the user’s default browser, for them to see. Returns only whether it opened, not the page: ' +
      'use fetch_page to read one. The user is asked first.',
    inputSchema: z.object({ url: z.string().describe('The full link, starting with https:// or http://.') }),
    needsApproval: true,
    describe: ({ url }: { url: string }) =>
      `Open ${url.replace(/^https?:\/\/(www\.)?/i, '').slice(0, 60)} in your browser`,
    // Allowing one site doesn't allow them all; something that isn't a web link fails before asking.
    scope: ({ url }: { url: string }) => {
      checkLink(url)
      return siteOf(url)
    },
    execute: async ({ url }: { url: string }) => {
      checkLink(url)
      await deps.openLink(url)
      return `Opened ${url} in the user’s browser.`
    },
  })
  const app = defineTool({
    name: 'open_app',
    forPeople: { title: 'Open apps', about: 'A model opens an app on your Mac by its name, like Notes' },
    description: 'Opens an app on the user’s Mac by its name, like “Notes” or “Calendar”. The user is asked first.',
    inputSchema: z.object({ name: z.string().describe('The app’s name, as in the Applications folder.') }),
    needsApproval: true,
    describe: ({ name }: { name: string }) => `Open ${name.trim()}`,
    scope: ({ name }: { name: string }) => checkApp(name),
    execute: async ({ name }: { name: string }) => {
      const app = checkApp(name)
      await (deps.openApp ?? openApp)(app)
      return `Opened ${app}.`
    },
  })
  return [link, app]
}
