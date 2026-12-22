import { startsWords } from './fuzzy'

/**
 * Open folder in… (Liam: "shouldn't I be able to 'open in vscode' from ⌘K?"): the chat's linked
 * folder in an editor, Finder or a terminal, as T3 Code's Open in does. ⌘K lists the ones on this
 * Mac. Nothing about the chat goes with it; Continue on… (8.8) is for that.
 */

export type OpenInAppId =
  'vscode' | 'cursor' | 'windsurf' | 'zed' | 'sublime' | 'xcode' | 'finder' | 'terminal' | 'iterm' | 'ghostty' | 'warp'

export interface OpenInApp {
  id: OpenInAppId
  name: string
  /** macOS finds the app by it, wherever it's installed, and opens the folder with it (`open -b`). */
  bundleId: string
  /** Other words that find it in ⌘K, "vscode" for VS Code. Not "show": too many commands start with it. */
  keywords?: string
  /**
   * How it takes a folder, when not as a file to open: Ghostty only takes one as it starts, and Warp
   * by its own link.
   */
  opens?: 'finder' | 'ghostty' | 'warp'
}

/** In the order ⌘K lists them before you've used any: editors, Finder, then terminals. */
export const OPEN_IN_APPS: OpenInApp[] = [
  { id: 'vscode', name: 'VS Code', bundleId: 'com.microsoft.VSCode', keywords: 'vscode visual studio' },
  { id: 'cursor', name: 'Cursor', bundleId: 'com.todesktop.230313mzl4w4u92' },
  { id: 'windsurf', name: 'Windsurf', bundleId: 'com.exafunction.windsurf' },
  { id: 'zed', name: 'Zed', bundleId: 'dev.zed.Zed' },
  { id: 'sublime', name: 'Sublime Text', bundleId: 'com.sublimetext.4', keywords: 'subl' },
  { id: 'xcode', name: 'Xcode', bundleId: 'com.apple.dt.Xcode' },
  { id: 'finder', name: 'Finder', bundleId: 'com.apple.finder', keywords: 'reveal', opens: 'finder' },
  { id: 'terminal', name: 'Terminal', bundleId: 'com.apple.Terminal', keywords: 'shell' },
  { id: 'iterm', name: 'iTerm', bundleId: 'com.googlecode.iterm2', keywords: 'iterm2 terminal' },
  { id: 'ghostty', name: 'Ghostty', bundleId: 'com.mitchellh.ghostty', keywords: 'terminal', opens: 'ghostty' },
  { id: 'warp', name: 'Warp', bundleId: 'dev.warp.Warp-Stable', keywords: 'terminal', opens: 'warp' },
]

/** An app on this Mac that can open the folder, as main lists it for ⌘K. */
export interface OpenInChoice {
  id: OpenInAppId
  name: string
  /** Its own icon, as a data: URL, or null when macOS gave none. */
  icon: string | null
}

export const openInApp = (id: string): OpenInApp | undefined => OPEN_IN_APPS.find((a) => a.id === id)

/** What ⌘K's row says, and what it's searched by. */
export const openInLabel = (app: Pick<OpenInApp, 'name'>): string => `Open in ${app.name}`
const searchText = (app: Pick<OpenInApp, 'name' | 'keywords'>): string =>
  [openInLabel(app), app.keywords ?? ''].join('\n')

/** The words of a search that only say what to do, not where: "open in", "open folder in". */
const VERBS = new Set(['open', 'folder', 'in', 'with'])

/**
 * Whether ⌘K's top level lists "Open in `app`" for `query`: each word has to start one of its words,
 * and one has to name the app ("open in vs", "zed", "terminal"), so "open" alone doesn't fill the
 * list with every editor.
 */
export function openInMatches(query: string, app: Pick<OpenInApp, 'name' | 'keywords'>): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const naming = words.filter((w) => !VERBS.has(w))
  if (naming.length === 0) return false
  const name = [app.name, app.keywords ?? ''].join('\n')
  return startsWords(query, `Open folder in with ${searchText(app)}`) && startsWords(naming.join(' '), name)
}

/**
 * The search starts with "open", so ⌘K lists the apps above its commands: "open in vs" is after
 * VS Code. Without it ("code"), they go below, so Copy code block keeps the top row.
 */
export const opensWithOpen = (query: string): boolean => /^\s*open\b/i.test(query)

/** Warp opens a new tab in a folder by its own link. */
export const warpUrl = (folder: string): string => `warp://action/new_tab?path=${encodeURIComponent(folder)}`
