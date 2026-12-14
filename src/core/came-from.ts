import { BROWSERS, FINDER, type AutomationAccess, type CameFrom } from '@shared/came-from'
import { isWebUrl } from '@shared/pages'
import type { RunHelper } from './ai/harness/helper/helper'

/**
 * Where you came from (10.1): what the app in front when you opened pockagent offers the composer.
 * A browser offers its tab and Finder its selection, once macOS lets pockagent ask them (until then,
 * 'ask', so the composer can offer to); any other app offers its name. A private window offers
 * nothing at all. Reading never asks macOS by itself: only `allow` does, when you click.
 */

export interface CameFromMac {
  /** The app in front before pockagent, or null. */
  app(): Promise<{ name: string; bundleId: string } | null>
  /** Whether macOS lets pockagent send the app Apple events, without asking. */
  access(bundleId: string): Promise<AutomationAccess>
  /**
   * A browser's front tab and whether its window is private, or null without one. Asks macOS the
   * first time; `waitForYou` while macOS may be asking you, which takes longer than an answer.
   */
  tab(bundleId: string, waitForYou: boolean): Promise<{ url: string; title: string; private: boolean } | null>
  /** Finder's selected files and folders, as paths. Asks macOS the first time, as `tab` does. */
  finderSelection(waitForYou: boolean): Promise<string[]>
}

/**
 * What the app you came from offers: read without asking macOS, unless `asking` (you clicked
 * "Show its tab" or "Show selected files"), which lets macOS ask. Null for nothing to offer.
 */
export async function cameFrom(
  mac: CameFromMac,
  {
    asking = false,
    reachable = isWebUrl,
  }: {
    asking?: boolean
    /**
     * Whether pockagent could fetch a tab's page: a web link, and in local-only mode one on your
     * network (Review 1). Any other tab (a new tab, `chrome://`, a file) offers the browser's name.
     */
    reachable?: (url: string) => boolean
  } = {},
): Promise<CameFrom | null> {
  const app = await mac.app()
  if (!app) return null
  const browser = BROWSERS[app.bundleId]
  const finder = app.bundleId === FINDER
  if (!browser && !finder) return { app }
  const named = browser ? { ...app, name: browser.name } : app
  const access = asking ? 'allowed' : await mac.access(app.bundleId)
  if (access === 'denied') return browser ? { app: named } : null
  if (access === 'ask') return browser ? { app: named, tab: 'ask' } : { app: named, files: 'ask' }
  if (finder) {
    const files = await mac.finderSelection(asking)
    // Finder with nothing selected says nothing worth sending.
    return files.length > 0 ? { app: named, files } : null
  }
  const tab = await mac.tab(app.bundleId, asking)
  // A private window's page is never offered, nor that you were in one.
  if (tab?.private) return null
  return tab && reachable(tab.url) ? { app: named, tab: { url: tab.url, title: tab.title } } : { app: named }
}

/** Whether macOS lets pockagent send `bundleId` Apple events, asked through the helper without a prompt. */
export async function automationAccess(run: RunHelper, bundleId: string): Promise<AutomationAccess> {
  for await (const line of run('automation', { bundleId })) {
    if (line.type !== 'automation') continue
    // An app that isn't running can't be asked; it's in front, so it is, but say "ask" if not.
    return line.access === 'allowed' || line.access === 'denied' ? line.access : 'ask'
  }
  return 'ask'
}
