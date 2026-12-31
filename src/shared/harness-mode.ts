import type { HarnessMode } from './types'

/**
 * A chat's mode while Claude Code or Codex works in its folder (the chip by the hammer): its name and
 * what it means, for the chip. Null is Settings → Tools' row for its harness, shown as the Ask, Edits
 * or Full access it gives.
 */
export const HARNESS_MODES: { mode: HarnessMode; name: string; about: string }[] = [
  { mode: 'ask', name: 'Ask', about: 'Asks before it edits a file or runs a command.' },
  {
    mode: 'edits',
    name: 'Edits',
    about: 'Edits most files in the folder without asking; asks before running a command.',
  },
  { mode: 'plan', name: 'Plan', about: 'Reads and makes a plan; changes nothing until you say go ahead.' },
  {
    mode: 'full',
    name: 'Full access',
    about:
      'Doesn’t ask before anything, even after reading a web page, except where your ask rules or safety checks say to. Codex runs outside its sandbox.',
  },
]

/**
 * The chip's modes in a Claude Code chat with no project, which has only the web to ask about (its
 * page reading, per site): Ask, as plain chat always was, or Full access.
 */
export const PLAIN_MODES: typeof HARNESS_MODES = [
  { mode: 'ask', name: 'Ask', about: 'Asks before it reads a web page, once for each site in the chat.' },
  { mode: 'full', name: 'Full access', about: 'Reads web pages without asking, even after a search.' },
]

/** The chip's modes in its order, for ⌘K's Next mode: one array each, so they compare equal. */
export const HARNESS_MODE_IDS: readonly HarnessMode[] = HARNESS_MODES.map((m) => m.mode)
export const PLAIN_MODE_IDS: readonly HarnessMode[] = PLAIN_MODES.map((m) => m.mode)

/** A mode in a chat with no project, where Edits and Plan (picked before the project went) ask. */
export const plainMode = (mode: HarnessMode): 'ask' | 'full' => (mode === 'full' ? 'full' : 'ask')

export const harnessModeName = (mode: HarnessMode | null): string =>
  HARNESS_MODES.find((m) => m.mode === mode)?.name ?? 'Default'
