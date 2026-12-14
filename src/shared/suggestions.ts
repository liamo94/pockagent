import type { CameFrom } from './came-from'
import { frecency, pickKey, type Picks } from './frecency'
import { placeholdersIn } from './placeholders'
import type { ClipboardOffer, SavedPrompt } from './types'

/**
 * Suggestions in an empty chat (10.6): a few things to ask about what's on offer right now, the tab
 * or files of the app you came from (10.1) or what you copied, written by pockagent with no model
 * call, and the saved prompts that fit. Clicking one attaches what it's about and fills in the
 * composer; you send it.
 */

export interface Suggestion {
  /** What the button says, and what goes in the composer. */
  text: string
  /** What it attaches first: the tab, the files, what's copied, or nothing. */
  attach: 'tab' | 'files' | 'clipboard' | null
  /** A saved prompt to run in place of `text` (runPrompt), which fills in its own placeholders. */
  promptId?: string
  /** Leaves the caret at the end for you to finish it ("Translate this into …"). */
  unfinished?: true
}

/** The most suggestions an empty chat shows. */
export const MAX_SUGGESTIONS = 4

/** Copied text that looks like code: brackets and semicolons, arrows, keywords, or indented lines. */
const CODE = /[{};]\s*$|=>|\b(function|def|const|let|import|return|class|fn|func|public|SELECT)\b|^\s{2,}\S/m

export function suggestionsFor(input: {
  cameFrom: CameFrom | null
  clipboard: ClipboardOffer | null
  prompts: SavedPrompt[]
  picks: Picks
  now: number
}): Suggestion[] {
  const { cameFrom, clipboard } = input
  const ready: Suggestion[] = []
  if (cameFrom && typeof cameFrom.tab === 'object') {
    ready.push({ text: 'Summarise this page', attach: 'tab' }, { text: 'What are the key points?', attach: 'tab' })
  } else if (cameFrom && Array.isArray(cameFrom.files)) {
    const these = cameFrom.files.length === 1 ? 'this file' : 'these files'
    ready.push({ text: `Summarise ${these}`, attach: 'files' })
  }
  if (clipboard?.kind === 'image') {
    ready.push({ text: 'What’s in this image?', attach: 'clipboard' })
  } else if (clipboard && !clipboard.preview) {
    // The chip shows only the kind (7.8), so code and prose can't be told apart.
    ready.push({ text: 'Explain this', attach: 'clipboard' })
  } else if (clipboard && CODE.test(clipboard.preview)) {
    ready.push(
      { text: 'Explain this code', attach: 'clipboard' },
      { text: 'Find bugs in this code', attach: 'clipboard' },
    )
  } else if (clipboard) {
    ready.push(
      { text: 'Fix the grammar', attach: 'clipboard' },
      { text: 'Translate this into ', attach: 'clipboard', unfinished: true },
    )
  }
  // Saved prompts that fit: one you've used from this app, or one that takes what's copied, the
  // most used first. At least one place is kept for them when any fit.
  const app = cameFrom?.app.bundleId
  const fits = input.prompts
    .map((prompt) => ({
      prompt,
      fromApp: app ? frecency(input.picks, pickKey.fromApp(app, prompt.id), input.now) : 0,
      clipboard: !!clipboard && placeholdersIn(prompt.text).has('clipboard'),
    }))
    .filter((p) => p.fromApp > 0 || p.clipboard)
    .sort(
      (a, b) =>
        b.fromApp - a.fromApp ||
        frecency(input.picks, pickKey.prompt(b.prompt.id), input.now) -
          frecency(input.picks, pickKey.prompt(a.prompt.id), input.now),
    )
    .map(({ prompt }): Suggestion => ({ text: prompt.name, attach: null, promptId: prompt.id }))
  const room = Math.max(fits.length > 0 ? 1 : 0, MAX_SUGGESTIONS - ready.length)
  const saved = fits.slice(0, room)
  return [...ready.slice(0, MAX_SUGGESTIONS - saved.length), ...saved]
}
