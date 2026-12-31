// Launches the built app (pnpm build) for screenshots, on a scratch data folder, with everything
// that reaches outside the app blocked: paste back, the clipboard, opening links and files.
/* global window, location, setTimeout */
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { _electron } from 'playwright-core'

export const REPO = resolve(import.meta.dirname, '../..')

// The test Electron is trusted for Accessibility, so a real ⌘V would land in the app in front.
const BLOCKED = new Set([
  'window.pasteBack',
  'window.openLink',
  'clipboard.write',
  'clipboard.writeImage',
  // Not previews.open: it only makes an in-app pockagent-preview:// page for an html or svg
  // block, and blocked, every Preview stays a blank white box. Links in it still go through
  // window.openLink.
  'vault.open',
  'vault.reveal',
])

/** A worktree doesn't download Electron: POCKAGENT_ELECTRON, then this checkout's, then the main checkout's. */
function electronPath() {
  if (process.env.POCKAGENT_ELECTRON) return process.env.POCKAGENT_ELECTRON
  const own = createRequire(join(REPO, 'package.json'))('electron')
  if (existsSync(own)) return own
  const main = join(
    process.env.HOME,
    'Documents/dev/pockagent/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron',
  )
  if (existsSync(main)) return main
  throw new Error('No Electron found: set POCKAGENT_ELECTRON')
}

/**
 * `extraArgs`: Chromium switches too, like a WAV in place of the microphone (12.25). `requires`:
 * scripts for main to load before the app, like clock.cjs.
 */
export async function launch(dataDir, extraArgs = [], requires = []) {
  const app = await _electron.launch({
    executablePath: electronPath(),
    args: [...requires.flatMap((file) => ['-r', file]), REPO, ...extraArgs],
    cwd: REPO,
    env: { ...process.env, POCKAGENT_DATA_DIR: dataDir },
  })
  // An app that started but failed a check below is closed, rather than left running.
  try {
    await app.evaluate(
      async ({ ipcMain }, blocked) => {
        // Main registers it once the chats are open, a moment after launch.
        for (let i = 0; i < 200 && !ipcMain._invokeHandlers.has('pockagent:invoke'); i++)
          await new Promise((resolve) => setTimeout(resolve, 50))
        const handler = ipcMain._invokeHandlers.get('pockagent:invoke')
        if (!handler) throw new Error('no pockagent:invoke handler')
        const skip = new Set(blocked)
        globalThis.__seen = []
        ipcMain._invokeHandlers.set('pockagent:invoke', (event, path, ...args) => {
          globalThis.__seen.push(path)
          return skip.has(String(path)) ? undefined : handler(event, path, ...args)
        })
      },
      [...BLOCKED],
    )
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    // A harmless call has to come through the wrapper before anything that could paste. A locked
    // app's window serves only the unlock API (7.17); unlocking registers the handler again, without
    // the wrapper, so never unlock in a script. The page can take a moment to answer at launch.
    let seen = []
    for (let i = 0; i < 20 && !seen.length; i++) {
      await page
        .evaluate(() =>
          location.hash === '#unlock' ? window.pockagent.unlock.problem() : window.pockagent.settings.get(),
        )
        .catch(() => {})
      seen = await app.evaluate(() => globalThis.__seen)
      if (!seen.length) await page.waitForTimeout(100)
    }
    if (!seen.length) throw new Error('The paste guard sees no calls; stopping before anything pastes.')
    await app.evaluate(({ BrowserWindow }) => {
      // Not the see-through window ⌘⇧E's morph draws in (main/morph.ts), which never takes the keyboard.
      const win = BrowserWindow.getAllWindows().find((w) => w.isFocusable())
      win.show()
      win.focus()
    })
    return { app, page }
  } catch (error) {
    await app.close().catch(() => {})
    throw error
  }
}

/** Runs a command from shared/commands.ts, in main or the window. */
export const run = (page, id) => page.evaluate((command) => window.pockagent.commands.run(command), id)

export const say = (text) => process.stdout.write(`${text}\n`)
