import { homedir } from 'node:os'
import { join } from 'node:path'
import { app, BrowserWindow, nativeTheme, shell } from 'electron'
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
 * that takes your recovery code, starts fresh with the chats moved aside, or quits. The UI is the
 * app's own page, shown as `#unlock` (renderer/src/components/UnlockView.tsx). Resolves to
 * whether to go on and open the app, once the code saved the key or the chats were moved aside.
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
