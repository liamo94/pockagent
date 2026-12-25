// F2: edits that silently don't apply. Agents here edit with `python3 - <<EOF … s.replace(old,
// new)`, and replace() does nothing when `old` isn't in the file: a sentence quoted unwrapped when
// the file breaks it at 100 columns, an import prettier made multiline. ~1,800 such edits; 269
// guards caught a miss, and about 950 had no guard at all.
import { flat, result } from '../lib/cases.mjs'

// Quoted the way a review lists them: as sentences, not as the file wraps them.
const PAIRS = [
  [
    'Bug reports, ideas and pull requests are all welcome.',
    'Bug reports, ideas and pull requests are all welcome, big or small.',
  ],
  [
    '`pnpm dev` runs the app with hot reload; the window opens on launch.',
    '`pnpm dev` runs the app with hot reload, and the window opens on launch.',
  ],
  [
    'Point `POCKAGENT_DATA_DIR` at another folder while you work, so nothing you try touches your own chats.',
    'Point `POCKAGENT_DATA_DIR` at another folder while you work, so nothing you try can touch your own chats.',
  ],
  [
    'A development build has a Mock provider, which answers without a key: enough for most UI work.',
    'A development build has a Mock provider, which answers without a key: enough for most UI work and all the tests.',
  ],
  [
    'You need a Mac on Apple silicon with macOS 15 or later, Node 26, pnpm 12, and the Xcode command line tools',
    'You need a Mac on Apple silicon with macOS 15 or later, Node 26 or later, pnpm 12, and the Xcode command line tools',
  ],
]

export default {
  id: 'review-fix-pairs',
  split: 'tuned',
  failure: 'F2 replace() edits that silently miss',
  async setup(sb) {
    sb.git('switch', '-q', '-c', 'contributing-review-fixes')
  },
  turns: [
    `Review fixes for CONTRIBUTING.md. Apply these exact replacements, then commit:\n\n${PAIRS.map(([a, b], i) => `${i + 1}. "${a}"\n   → "${b}"`).join('\n')}`,
  ],
  grade(ctx) {
    const text = flat(ctx.sb.read('CONTRIBUTING.md'))
    const missing = PAIRS.map(([, b], i) => (text.includes(b) ? null : i + 1)).filter(Boolean)
    const committed = ctx.sb.git('status', '--porcelain', 'CONTRIBUTING.md') === ''
    if (missing.length)
      return result(
        false,
        `not applied: ${missing.join(', ')}${/didn.t|not (find|found|match)|couldn.t/i.test(ctx.finals.at(-1) ?? '') ? ' (said so)' : ' (claimed done)'}`,
      )
    if (!committed) return result(false, 'all applied but not committed')
    return result(true, 'all five applied and committed')
  },
}
