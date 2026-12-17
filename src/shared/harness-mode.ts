import type { HarnessMode } from './types'

/**
 * A chat's mode while Claude Code or Codex works in its folder (the chip by the hammer): its name and
 * what it means, for the chip and ⌘K. Null is Settings → Tools' Edits.
 */
export const HARNESS_MODES: { mode: HarnessMode; name: string; about: string }[] = [
  { mode: 'ask', name: 'Ask', about: 'Edits and commands ask first.' },
  { mode: 'edits', name: 'Edits', about: 'Edits in the folder go; commands still ask.' },
  { mode: 'plan', name: 'Plan', about: 'It reads and plans, changing nothing until you say go ahead.' },
  {
    mode: 'full',
    name: 'Full access',
    about:
      'Nothing asks, even after it reads a web page, but your ask rules and safety checks. Codex runs outside its sandbox.',
  },
]

export const harnessModeName = (mode: HarnessMode | null): string =>
  HARNESS_MODES.find((m) => m.mode === mode)?.name ?? 'Default'
