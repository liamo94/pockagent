import { siteOf } from './pages'

/**
 * Where you came from (10.1): the app in front when you opened pockagent, and what it can offer the
 * composer: a browser's tab as its page, Finder's selected files, or else the app's name, which tells
 * the model what you're working in. See docs/concepts/context.md.
 */

/** Browsers whose tab pockagent reads, by bundle ID, and how each tells a private window. */
export const BROWSERS: Record<string, { name: string; kind: 'safari' | 'chromium' | 'arc' }> = {
  'com.apple.Safari': { name: 'Safari', kind: 'safari' },
  'com.apple.SafariTechnologyPreview': { name: 'Safari Technology Preview', kind: 'safari' },
  'com.google.Chrome': { name: 'Chrome', kind: 'chromium' },
  'com.google.Chrome.beta': { name: 'Chrome Beta', kind: 'chromium' },
  'com.microsoft.edgemac': { name: 'Edge', kind: 'chromium' },
  'com.brave.Browser': { name: 'Brave', kind: 'chromium' },
  'com.vivaldi.Vivaldi': { name: 'Vivaldi', kind: 'chromium' },
  'company.thebrowser.Browser': { name: 'Arc', kind: 'arc' },
}

export const FINDER = 'com.apple.finder'

/**
 * Whether pockagent may ask an app for its tab or selection (macOS's Automation permission): yes,
 * no, or not yet asked. macOS asks the first time pockagent sends the app an Apple event.
 */
export type AutomationAccess = 'allowed' | 'denied' | 'ask'

/** What the app you came from offers the composer. */
export interface CameFrom {
  app: { name: string; bundleId: string }
  /** A browser's front tab; 'ask' until macOS has let pockagent read that browser. Missing for a private window. */
  tab?: { url: string; title: string } | 'ask'
  /** Finder's selected files and folders, as paths; 'ask' until macOS has let pockagent read Finder. */
  files?: string[] | 'ask'
}

/**
 * The app's name when all it offers is itself: not a browser's tab or Finder's files. Its chip
 * would only add a line naming it, so it's ⌘K's "Tell the model you came from …" instead (Liam).
 */
export const appOnly = (cameFrom: CameFrom | null | undefined): string | null =>
  cameFrom && cameFrom.tab === undefined && cameFrom.files === undefined ? cameFrom.app.name : null

/** How an app you came from goes to the model: a line in your message, from pockagent, not the app. */
export const appText = (name: string): string => `[The user opened pockagent from ${name}.]`

/** What ⌘K offers to attach from the app you came from: a tab or Finder's files, and its row's words. */
export interface AttachOffer {
  kind: 'tab' | 'files'
  label: string
}

/**
 * What ⌘K offers to attach from the app you came from, or null when all it offers is its name
 * (Liam: no chip over the composer every time). Before macOS lets pockagent read the app, it
 * offers to, and macOS asks.
 */
export function attachOffer({ app, tab, files }: CameFrom): AttachOffer | null {
  if (tab === 'ask') return { kind: 'tab', label: `Let pockagent read ${app.name}’s tab` }
  if (tab) return { kind: 'tab', label: `Attach ${app.name}’s tab: ${tab.title || siteOf(tab.url)}` }
  if (files === 'ask') return { kind: 'files', label: 'Let pockagent read Finder’s selection' }
  if (!files) return null
  if (files.length > 1) return { kind: 'files', label: `Attach ${files.length} items selected in Finder` }
  return { kind: 'files', label: `Attach ${files[0]!.split('/').pop() || files[0]} from Finder` }
}
