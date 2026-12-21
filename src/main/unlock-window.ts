import { homedir } from 'node:os'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, nativeTheme, shell } from 'electron'
import { recoverKey, setAside, type ChatsLocked, type Keychain } from '@core/storage/database-key'
import { localeSwitch } from '@shared/locale'
import { serveApi } from './ipc'
import { devServerUrl } from './dev-server'

interface Unlocking {
  locked: ChatsLocked
  dataDir: string
  keychain: Keychain
  /** Settings' theme, so the window looks like the app. */
  theme: string
  /** The chats were unlocked with the code (true), or moved aside for a fresh start (false). */
  onUnlocked: (withCode: boolean) => void
}

/**
 * What opens instead of the app when the chats can't be unlocked at launch (7.17): a small window
 * that takes your recovery code, starts fresh with the chats moved aside, tries again, or quits. The UI is the
 * app's own page, shown as `#unlock` (renderer/src/components/UnlockView.tsx). Resolves to
 * whether to go on: once the code saved the key, the chats were moved aside, or to try again.
 */
export function askToUnlock({ locked, dataDir, keychain, theme, onUnlocked }: Unlocking): Promise<boolean> {
  return new Promise((resolve) => {
    const win = new BrowserWindow({
      width: 480,
      height: 420,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      title: 'Unlock your chats',
      // The page's background is the theme's, slightly see-through for the main window's blur; under
      // it, the app's own near-black or near-white rather than Electron's grey (Review 4).
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#0c0c0d' : '#fafafa',
      show: false,
      webPreferences: {
        preload: join(import.meta.dirname, '../preload/index.cjs'),
        sandbox: true,
        contextIsolation: true,
        // Your Mac's language, for dates and numbers (13.15).
        additionalArguments: localeSwitch(),
      },
    })
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (event) => event.preventDefault())

    let done = false
    // After the call that ended it has answered, so the page isn't left waiting.
    const finish = (goOn: boolean): void => {
      if (done) return
      done = true
      setImmediate(() => {
        stop()
        if (!win.isDestroyed()) win.destroy()
        resolve(goOn)
      })
    }
    const stop = serveApi(
      {
        unlock: {
          problem: async () => ({
            reason: locked.reason,
            message: locked.message,
            chatsPath: locked.chatsPath.replace(homedir(), '~'),
            theme,
          }),
          recover: async (code) => {
            await recoverKey(dataDir, String(code), keychain)
            onUnlocked(true)
            finish(true)
          },
          startFresh: async () => {
            const name = setAside(dataDir)
            onUnlocked(false)
            finish(true)
            return name
          },
          quit: async () => finish(false),
          retry: async () => relaunch(),
          reveal: async () => shell.showItemInFolder(locked.chatsPath),
        },
      },
      win.webContents,
    )
    win.on('closed', () => finish(false))

    const dev = devServerUrl()
    if (dev) void win.loadURL(`${dev}#unlock`)
    else void win.loadFile(join(import.meta.dirname, '../renderer/index.html'), { hash: 'unlock' })
    win.once('ready-to-show', () => {
      win.show()
      // pockagent has no Dock icon, so macOS won't bring a new window forward by itself.
      app.focus({ steal: true })
    })
  })
}

/** What to do about chats that can't be opened for a reason the recovery code can't fix. */
export type CantOpenChoice = 'retry' | 'fresh' | 'quit'

/**
 * When the chats can't be opened and a code won't help (pre-release review): the Keychain isn't
 * available, another program has the file locked, or the file is damaged. Before, an error box
 * and Quit, at every launch, with Restore a backup inside the app it stopped. Now: Try Again, Show
 * in Finder, Start Fresh… (the chats moved aside, as the unlock window does, so the app opens and
 * a backup can be restored), or Quit. Start fresh only when there are chats to move aside and the
 * Keychain works, since a new key needs it too.
 */
export async function askWhenChatsWontOpen({
  message,
  chatsPath,
  canStartFresh,
}: {
  message: string
  chatsPath: string
  canStartFresh: boolean
}): Promise<CantOpenChoice> {
  const buttons = ['Try Again', 'Show in Finder', ...(canStartFresh ? ['Start Fresh…'] : []), 'Quit']
  for (;;) {
    // Each time: after Show in Finder, Finder is in front, and pockagent has no Dock icon or window.
    app.focus({ steal: true })
    const { response } = await dialog.showMessageBox({
      type: 'warning',
      message: 'pockagent can’t open your chats',
      detail: canStartFresh
        ? `${message}\n\nYour chats are still there. If trying again doesn’t help, Start Fresh moves them aside and opens pockagent, where you can restore a backup (Settings → Data).`
        : message,
      buttons,
      defaultId: 0,
      cancelId: buttons.length - 1,
    })
    const chosen = buttons[response]
    if (chosen === 'Try Again') return 'retry'
    if (chosen === 'Show in Finder') {
      shell.showItemInFolder(chatsPath)
      continue
    }
    if (chosen === 'Start Fresh…') {
      app.focus({ steal: true })
      const { response: sure } = await dialog.showMessageBox({
        type: 'warning',
        message: 'Start with no chats?',
        detail:
          'Your chats move aside, still encrypted, as chats-locked-…sqlite in the same folder, with their key. Your recovery code still opens them. Then restore a backup in Settings → Data, if you have one.',
        buttons: ['Start Fresh', 'Back'],
        defaultId: 1,
        cancelId: 1,
      })
      if (sure === 0) return 'fresh'
      continue
    }
    return 'quit'
  }
}

/**
 * Try again starts pockagent afresh rather than in the same process: Electron's Keychain access is
 * set up once, so after a Keychain question answered no, it would only fail again without asking.
 */
export function relaunch(): void {
  app.relaunch()
  app.exit(0)
}
