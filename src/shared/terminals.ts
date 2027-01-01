/**
 * Your terminal (Liam): the one Settings → General → Terminal picks, which Continue on…'s "claude
 * in …" and "codex in …" open, and which ⌘K's "Open in terminal" lists first. Ghostty and iTerm get
 * a new tab when they're already open, and Warp always does; Terminal has no tab command, so it
 * opens a window.
 */

export const TERMINAL_IDS = ['terminal', 'iterm', 'ghostty', 'warp'] as const
export type TerminalId = (typeof TERMINAL_IDS)[number]

export const TERMINAL_NAMES: Record<TerminalId, string> = {
  terminal: 'Terminal',
  iterm: 'iTerm',
  ghostty: 'Ghostty',
  warp: 'Warp',
}

export const isTerminal = (id: string): id is TerminalId => (TERMINAL_IDS as readonly string[]).includes(id)

/**
 * Which one you have when you haven't picked: Ghostty first, as Continue on… used before there was
 * a choice, then iTerm, Warp, and Terminal, which every Mac has.
 */
const FIRST_FOUND: TerminalId[] = ['ghostty', 'iterm', 'warp', 'terminal']

/** Your terminal: the one you picked while it's installed, else the first of FIRST_FOUND here. */
export function yourTerminal(picked: TerminalId | null, installed: readonly string[]): TerminalId {
  if (picked && installed.includes(picked)) return picked
  return FIRST_FOUND.find((id) => installed.includes(id)) ?? 'terminal'
}

/**
 * The terminal a command runs in (Continue on…): yours, unless it's Warp, whose links open a tab
 * but can't run anything in it, so then the next one you have.
 */
export function commandTerminal(picked: TerminalId | null, installed: readonly string[]): TerminalId {
  const yours = yourTerminal(picked, installed)
  return yours === 'warp'
    ? yourTerminal(
        null,
        installed.filter((id) => id !== 'warp'),
      )
    : yours
}

/**
 * `apps` (Open folder in…'s, in order) with your terminal moved up to where the terminals start,
 * so "open in terminal" lists it first.
 */
export function yourTerminalFirst<T extends { id: string }>(apps: T[], picked: TerminalId | null): T[] {
  const yours = yourTerminal(
    picked,
    apps.map((a) => a.id),
  )
  const first = apps.findIndex((a) => isTerminal(a.id))
  const at = apps.findIndex((a) => a.id === yours)
  if (first < 0 || at <= first) return apps
  const rest = apps.filter((_, i) => i !== at)
  return [...rest.slice(0, first), apps[at]!, ...rest.slice(first)]
}

/** `text` as one word to a shell, in single quotes, so a space or `$` in a path stays in it. */
export const shellQuote = (text: string): string => `'${text.replace(/'/g, `'\\''`)}'`

/** `text` as it is when a shell would read it as one word already, else quoted. */
export const shellWord = (text: string): string => (/^[\w@%+=:,./-]+$/.test(text) ? text : shellQuote(text))

/**
 * What's typed into a terminal that only takes text (iTerm, Terminal): go to `folder`, then run
 * `command` if there is one.
 */
export const shellLine = (folder: string, command?: string): string =>
  `cd ${shellQuote(folder)}${command ? ` && ${shellQuote(command)}` : ''}`
