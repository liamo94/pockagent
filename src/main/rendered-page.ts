import { app, BrowserWindow, session, type Event, type Session, type WebContents } from 'electron'
import type { RenderPage } from '@core/ai/context/web-page'
import { USER_AGENT } from '@core/lib/web-fetch'
import type { SettingsStore } from '@core/settings/settings-store'
import { isWebUrl, siteOf } from '@shared/pages'

/**
 * Pages that need JavaScript (9.20): a thin page loaded again in a hidden window that runs its
 * scripts, read once it stops changing. The window is a signed-out visitor: a session kept in
 * memory only and cleared after every page, so no cookie or login reaches it and nothing it sets
 * stays. Every page in it is sandboxed as an iframe would be: it can't print, show dialogs, open
 * windows or download. It can't ask for permissions or play sound either, and with `sameSite`
 * (fetch_page) it can't leave the link's site. Local-only mode's guard covers its
 * session as every other (local-only.ts). One page at a time, since they share the session.
 */

/** No `persist:`, so Chromium keeps it in memory only. */
const PARTITION = 'pockagent-pages'
/** Gives up waiting for the page's load event after this long, and reads what's there. */
const LOAD_MS = 15_000
/** The longest it waits after loading for the text to stop changing. */
const SETTLE_MS = 8_000
/** Text that hasn't changed for this long has settled. */
const QUIET_MS = 1_000
const POLL_MS = 250
/** As a plain fetch reads (web-page.ts). */
const MAX_HTML_CHARS = 5 * 1024 * 1024
/** A world of our own to read the page from, so its scripts can't change what reading sees. */
const READER_WORLD = 1009

let pages: Session | null = null
let queue: Promise<unknown> = Promise.resolve()

/** Loads pages with their JavaScript while Settings → Tools → Run pages’ JavaScript is on. */
export const pageRenderer =
  (settings: SettingsStore): RenderPage =>
  (url, options) => {
    if (!settings.settings.pageScripts) return Promise.resolve(null)
    const run = queue.then(() => load(url, options))
    queue = run.catch(() => {})
    return run
  }

function pagesSession(): Session {
  if (pages) return pages
  pages = session.fromPartition(PARTITION, { cache: false })
  // Your Mac's languages, as before 13.15: Chromium would say English, the only strings it has.
  pages.setUserAgent(USER_AGENT, app.getPreferredSystemLanguages().join(',') || undefined)
  pages.setPermissionRequestHandler((_contents, _permission, done) => done(false))
  pages.setPermissionCheckHandler(() => false)
  pages.on('will-download', (event) => event.preventDefault())
  pages.setSpellCheckerEnabled(false)
  // window.print() showed the Mac's print panel (Review of Phase 9). A sandbox in the page's own
  // headers is enforced by Chromium in the page and every frame it makes, where swapping print()
  // out from a script wouldn't reach them all: scripts run and keep their origin (so storage
  // works), and nothing else is allowed.
  pages.webRequest.onHeadersReceived({ urls: ['http://*/*', 'https://*/*'] }, (details, done) => {
    if (details.resourceType !== 'mainFrame' && details.resourceType !== 'subFrame') return done({})
    const headers = { ...details.responseHeaders }
    const key =
      Object.keys(headers).find((k) => k.toLowerCase() === 'content-security-policy') ?? 'Content-Security-Policy'
    headers[key] = [...(headers[key] ?? []), SANDBOX]
    done({ responseHeaders: headers })
  })
  return pages
}

/**
 * What a page here may do: run scripts with its own origin, and fill in forms. Not print, show
 * dialogs, open windows, download or move the top page.
 */
const SANDBOX = 'sandbox allow-scripts allow-same-origin allow-forms'

async function load(
  url: string,
  { signal, sameSite }: { signal?: AbortSignal; sameSite: boolean },
): Promise<{ html: string; url: string } | null> {
  signal?.throwIfAborted()
  if (!isWebUrl(url)) return null
  const site = siteOf(url)
  const visitor = pagesSession()
  const window = new BrowserWindow({
    show: false,
    width: 1280,
    height: 900,
    webPreferences: {
      session: visitor,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      images: false,
      webgl: false,
      disableDialogs: true,
      // A hidden window's timers are slowed down otherwise, and pages build themselves with them.
      backgroundThrottling: false,
      spellcheck: false,
      devTools: false,
      navigateOnDragDrop: false,
      autoplayPolicy: 'document-user-activation-required',
    },
  })
  const contents = window.webContents
  contents.setAudioMuted(true)
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  // The page itself stays on the web, and with `sameSite` on its site; frames inside it may load
  // other sites (embeds), but never another kind of link, which could open an app.
  const keepOn = (event: Event<{ url: string; isMainFrame: boolean }>): void => {
    const to = event.url
    if (
      event.isMainFrame ? !isWebUrl(to) || (sameSite && siteOf(to) !== site) : !/^(https?|about|data|blob):/i.test(to)
    )
      event.preventDefault()
  }
  contents.on('will-frame-navigate', keepOn)
  contents.on('will-redirect', keepOn)
  const stop = (): void => window.destroy()
  signal?.addEventListener('abort', stop, { once: true })
  try {
    // A page that moves itself on before loading (a script's redirect) still gets read.
    const loaded = await Promise.race([
      contents.loadURL(url).then(
        () => true,
        (error: { code?: string }) => error.code === 'ERR_ABORTED',
      ),
      wait(LOAD_MS).then(() => true),
    ])
    if (!loaded) return null
    await settle(contents, signal)
    const [html, at] = (await contents.executeJavaScriptInIsolatedWorld(READER_WORLD, [
      { code: `[document.documentElement.outerHTML.slice(0, ${MAX_HTML_CHARS}), location.href]` },
    ])) as [string, string]
    return { html, url: isWebUrl(at) ? at : url }
  } catch (error) {
    if (signal?.aborted) throw signal.reason
    throw error
  } finally {
    signal?.removeEventListener('abort', stop)
    if (!window.isDestroyed()) window.destroy()
    await visitor.clearStorageData().catch(() => {})
  }
}

/** Waits until the page's text stops changing for a moment, or SETTLE_MS at most. */
async function settle(contents: WebContents, signal?: AbortSignal): Promise<void> {
  const until = Date.now() + SETTLE_MS
  let length = -1
  let since = Date.now()
  while (Date.now() < until) {
    await wait(POLL_MS)
    signal?.throwIfAborted()
    const now = (await contents.executeJavaScriptInIsolatedWorld(READER_WORLD, [
      { code: 'document.body ? document.body.innerText.length : 0' },
    ])) as number
    if (now !== length) {
      length = now
      since = Date.now()
    } else if (length > 0 && Date.now() - since >= QUIET_MS) return
  }
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
