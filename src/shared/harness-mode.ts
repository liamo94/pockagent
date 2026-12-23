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

export const harnessModeName = (mode: HarnessMode | null): string =>
  HARNESS_MODES.find((m) => m.mode === mode)?.name ?? 'Default'
