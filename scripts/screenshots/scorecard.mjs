// Builds the scorecard page from docs/scorecard/<round>.json and each round's screenshots, ready to
// publish as the private Artifact named in DECISIONS (Polish checkpoints). Oldest round first.
// node scripts/screenshots/scorecard.mjs <site folder> <round>[=<screenshots folder>] ...
// A round without a folder shows the screenshots already in <site folder>/<round>/, if any, else only
// its scores: an Artifact holds about three rounds of screenshots. A publish keeps the files it
// isn't given, so a round published before needs only empty .jpg files of the same names there.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { REPO, say } from './app.mjs'

const CRITERIA = ['professional', 'easy', 'accessible', 'cool']

// The pages on Phase 12's checklist (HISTORY), in its order, and the screenshots that show each.
const PAGES = [
  ['Welcome and unlock', /--(welcome(-\d-\w+)?|unlock)$/],
  ['Chat in the small window', /-small--chat-/],
  ['Chat in the expanded window, with the sidebar', /-expanded--chat-/],
  ['Quick answer', /-quick--/],
  ['⌘K and its pages', /--palette/],
  ['Settings → Providers', /--settings-00-/],
  ['Settings → Chat', /--settings-0[1-7]-/],
  ['Settings → Audio, Usage, Shortcuts and Appearance', /--settings-(0[89]|1[012])-/],
  ['Settings → Tools, MCP servers, skills and plugins', /--settings-1[3-7]-/],
  ['Settings → Privacy, Data, General and Developer', /--settings-(1[89]|2[01])-/],
  ['Settings → About', /--settings-22-/],
  ['The usage dashboard', /-expanded--usage$/],
  ['The inspector', /-expanded--inspector/],
  ['The tool log', /--tool-log/],
  ['Dialogs and toasts', /--(dialog|toast)-/],
]

const [site, ...specs] = process.argv.slice(2)
if (!site || !specs.length) throw new Error('Usage: scorecard.mjs <site folder> <round>=<screenshots folder> ...')

const rounds = specs.map((spec) => {
  const [id, shotsDir] = spec.split('=')
  const scores = JSON.parse(readFileSync(join(REPO, 'docs/scorecard', `${id}.json`), 'utf8'))
  mkdirSync(join(site, id), { recursive: true })
  const names = (shotsDir ? readdirSync(shotsDir) : readdirSync(join(site, id)))
    .filter((f) => f.endsWith(shotsDir ? '.png' : '.jpg'))
    .map((f) => f.slice(0, -4))
    .sort()
  for (const name of names) {
    const jpg = join(site, id, `${name}.jpg`)
    if (existsSync(jpg)) continue
    // Half size (the shots are 2x) and JPEG, so a round of 170 stays a few MB.
    const width = Number(
      execFileSync('sips', ['-g', 'pixelWidth', join(shotsDir, `${name}.png`)])
        .toString()
        .match(/\d+$/m)[0],
    )
    execFileSync(
      'sips',
      [
        '-s',
        'format',
        'jpeg',
        '-s',
        'formatOptions',
        '78',
        '--resampleWidth',
        String(Math.round(width / 2)),
        join(shotsDir, `${name}.png`),
        '--out',
        jpg,
      ],
      { stdio: 'ignore' },
    )
  }
  return {
    id,
    label: scores.label,
    date: scores.date,
    pages: PAGES.map(([title, pattern], i) => {
      const blind = scores.blind[i]
      const claude = scores.claude[i]
      if (blind.page !== title || claude.page !== title)
        throw new Error(`${id}.json: page ${i + 1} should be "${title}"`)
      return {
        title,
        blind: Object.fromEntries(CRITERIA.map((c) => [c, blind[c]])),
        mine: Object.fromEntries(CRITERIA.map((c) => [c, claude[c]])),
        final: Object.fromEntries(CRITERIA.map((c) => [c, Math.min(blind[c], claude[c])])),
        blindNotes: blind.below9,
        myNotes: claude.below9,
        shots: names
          .filter((n) => pattern.test(n))
          .map((n) => ({
            file: `${id}/${n}.jpg`,
            theme: n.split('-')[0],
            size: n.split('--')[0].split('-').slice(1).join('-'),
            name: n.split('--')[1],
          })),
      }
    }),
  }
})

const template = readFileSync(join(import.meta.dirname, 'scorecard.html'), 'utf8')
const data = JSON.stringify({ rounds }).replaceAll('</', '<\\/')
writeFileSync(
  join(site, 'index.html'),
  template.replace(/\/\*DATA\*\/\s*null/, () => data),
)
say(`Wrote ${join(site, 'index.html')}: ${rounds.length} round(s)`)
