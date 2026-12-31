import type { ModelRef } from './types'

/**
 * What you pick in ⌘K, and how much: each pick adds 1 to a score that halves every few days, so
 * something you pick every day stays near the top and something you stopped using drifts down
 * over a week or so. Picks in ⌘K count, and a / command's counts for its ⌘K command, but not
 * shortcuts or buttons. The / menu keeps its own too (`slash:<kind>:<name>`), for its Recent.
 */
export interface Pick {
  score: number
  /** When the score was last worked out, in ms. */
  at: number
}

/**
 * Picks by what was picked: `command:new-chat`, `model:anthropic/opus`, `chat:<id>`, `prompt:<id>`,
 * `folder:<path>`, saved prompts run from an app, `app:<bundle ID>:prompt:<id>` (10.6), and the /
 * menu's, `slash:builtin:compact` (shared/slash-commands.ts).
 */
export type Picks = Record<string, Pick>

export const HALF_LIFE_MS = 3.5 * 24 * 60 * 60 * 1000
/** Below this a pick is forgotten: about two weeks after a single pick. */
const FORGOTTEN = 0.05
/** The most kept, so state.json stays small with thousands of chats. */
const MAX_PICKS = 300

export const pickKey = {
  command: (id: string): string => `command:${id}`,
  model: (model: ModelRef): string => `model:${model.providerId}/${model.modelId}`,
  chat: (id: string): string => `chat:${id}`,
  prompt: (id: string): string => `prompt:${id}`,
  folder: (path: string): string => `folder:${path}`,
  /** An app Open folder in… opened a folder in. */
  openIn: (appId: string): string => `open-in:${appId}`,
  /** A saved prompt run from an app (10.6), so an empty chat opened from it suggests it. */
  fromApp: (bundleId: string, promptId: string): string => `app:${bundleId}:prompt:${promptId}`,
}

/** `pick`'s score now, faded since it was worked out. */
const faded = (pick: Pick, now: number): number => pick.score * 0.5 ** (Math.max(0, now - pick.at) / HALF_LIFE_MS)

/** How much you've picked `key` lately: 0 for never, about 1 for once just now. */
export const frecency = (picks: Picks, key: string, now: number): number => {
  const pick = picks[key]
  return pick ? faded(pick, now) : 0
}

/** The picks once you've picked `key` now, dropping ones faded to nothing. */
export function addPick(picks: Picks, key: string, now: number): Picks {
  const scored = Object.entries(picks)
    .map(([k, pick]) => [k, { score: faded(pick, now), at: now }] as const)
    .filter(([k, pick]) => k !== key && pick.score >= FORGOTTEN)
  const next = [[key, { score: frecency(picks, key, now) + 1, at: now }] as const, ...scored]
  return Object.fromEntries(next.sort(([, a], [, b]) => b.score - a.score).slice(0, MAX_PICKS))
}

/**
 * Picks from state.json, whatever's there: anything that isn't a score and a time is left out.
 * Older versions kept the last ten commands (`recentCommands`); those start as picks, newest
 * highest.
 */
export function readPicks(saved: unknown, recentCommands: unknown, now: number): Picks {
  if (saved && typeof saved === 'object') {
    return Object.fromEntries(
      Object.entries(saved).filter(
        ([, pick]) => typeof (pick as Pick | null)?.score === 'number' && typeof (pick as Pick | null)?.at === 'number',
      ),
    ) as Picks
  }
  if (!Array.isArray(recentCommands)) return {}
  const ids = recentCommands.filter((id): id is string => typeof id === 'string')
  return Object.fromEntries(
    ids.map((id, i) => [pickKey.command(id), { score: (ids.length - i) / ids.length, at: now }]),
  )
}
