import type { Element, Root, RootContent } from 'hast'
import { common, createLowlight } from 'lowlight'

/**
 * Guessing the language of a code block that names none. highlight.js scores a block against each
 * grammar it knows (its "relevance": a count of the keywords and patterns that matched), and its own
 * guess is whichever scores highest, however low: one matched word was enough to call
 * `git reset --soft HEAD~1` css. So a guess here has to be one of the languages replies are likely
 * to hold, score at least `MIN_SCORE` and beat every unrelated language by `minLead`; anything
 * less stays plain, with no colours. Shell commands and JSON are recognised before any scoring,
 * since a one-line command scores almost nothing in any grammar.
 */

/**
 * The languages a guess can name. The rest still compete, so a near tie with one leaves it plain.
 * Not SCSS or Less: braces and `name: value` lines make them top most code (160 lines of Go score
 * SCSS 100, Go 41).
 */
const LIKELY = new Set([
  'bash',
  'c',
  'cpp',
  'csharp',
  'css',
  'diff',
  'go',
  'java',
  'javascript',
  'json',
  'kotlin',
  'php',
  'python',
  'ruby',
  'rust',
  'sql',
  'swift',
  'typescript',
  'xml',
  'yaml',
])

/** Grammars close enough that one scoring near another isn't doubt about the language. */
const FAMILIES = [
  ['javascript', 'typescript'],
  ['c', 'cpp', 'objectivec'],
  ['css', 'scss', 'less'],
  ['xml', 'php-template'],
  ['bash', 'shell'],
  ['python', 'python-repl'],
]
const familyOf = (language: string): string[] => FAMILIES.find((family) => family.includes(language)) ?? [language]

/**
 * Measured on real blocks (code-language.test.ts): a short CSS rule scores 4, a sentence 1 to 3.
 * Scores grow with length and every grammar matches something, so a long block needs a bigger
 * lead: 300 lines of TSX score php 236, TypeScript 227, C# 219.
 */
const MIN_SCORE = 4
const minLead = (top: number): number => Math.max(1, top / 10)

/** Commands a line of shell usually starts with. Lower case only, so a sentence doesn't count. */
const COMMANDS = new Set(
  (
    'git gh pnpm npm npx yarn bun bunx deno node nvm brew cd ls mkdir rm rmdir cp mv touch cat echo ' +
    'export source curl wget chmod chown sudo ssh scp rsync docker kubectl pip pip3 pipx python ' +
    'python3 uv poetry conda cargo rustup go make cmake tar unzip zip grep rg find sed awk xargs ' +
    'open kill killall pkill ps lsof defaults launchctl xcode-select xcrun swift tsc vitest jest ' +
    'eslint prettier claude codex ln du df env which pwd head tail sort wc diff tee apt apt-get ' +
    'dnf yum pacman gem bundle rails rake mvn gradle dotnet terraform aws gcloud az vercel ' +
    'wrangler ffmpeg sh bash zsh fish ping dig nc'
  ).split(' '),
)

/** `$ ` or `% ` prompts, then `sudo` and `NAME=value` settings, before the command itself. */
const LEAD_IN = /^(?:[$%]\s+)?(?:sudo\s+)?(?:[A-Z_][A-Z0-9_]*=\S*\s+)*/

/** Every line is a shell command (or carries on the one before it), ignoring blanks and comments. */
function isShell(lines: string[]): boolean {
  let carriesOn = false
  for (const line of lines) {
    if (!carriesOn) {
      const command = line.replace(LEAD_IN, '').split(/\s/)[0] ?? ''
      if (!COMMANDS.has(command) && !command.startsWith('./')) return false
    }
    carriesOn = /(?:\\|&&|\|\||\|)$/.test(line)
  }
  return true
}

function isJson(text: string): boolean {
  if (!/^[[{]/.test(text)) return false
  try {
    JSON.parse(text)
    return true
  } catch {
    return false
  }
}

// rehype-highlight makes its own copy; this one only scores. Same grammars, same version.
const lowlight = createLowlight(common)
const GRAMMARS = lowlight.listLanguages()

/** The language a code block that names none is most likely in, or nothing if it's not clear. */
export function guessLanguage(code: string): string | undefined {
  const text = code.trim()
  if (!text) return undefined
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
  if (lines.length > 0 && isShell(lines)) return 'bash'
  if (isJson(text)) return 'json'

  const scores = new Map(GRAMMARS.map((name) => [name, lowlight.highlight(name, text).data?.relevance ?? 0]))
  const top = Math.max(...scores.values())
  if (top < MIN_SCORE) return undefined
  const best = GRAMMARS.find((name) => scores.get(name) === top && LIKELY.has(name))
  if (!best) return undefined
  const family = familyOf(best)
  const rival = Math.max(0, ...GRAMMARS.filter((name) => !family.includes(name)).map((name) => scores.get(name)!))
  return top - rival >= minLead(top) ? best : undefined
}

const textOf = (node: Element | RootContent): string =>
  node.type === 'text' ? node.value : node.type === 'element' ? node.children.map(textOf).join('') : ''

/**
 * A rehype plugin, run before rehype-highlight (with its own guessing off), that gives a code block
 * naming no language the one `guessLanguage` finds, as a `language-…` class. A block it isn't sure
 * about is left alone, so it stays plain.
 */
export function rehypeGuessLanguage() {
  return (tree: Root): void => {
    const visit = (node: Root | RootContent): void => {
      if (node.type !== 'root' && node.type !== 'element') return
      if (node.type === 'element' && node.tagName === 'pre') {
        const code = node.children.find(
          (child): child is Element => child.type === 'element' && child.tagName === 'code',
        )
        if (code) {
          const classes = Array.isArray(code.properties.className) ? code.properties.className.map(String) : []
          const named = classes.some((name) => /^(?:language-|lang-|no-?highlight$)/.test(name))
          const language = named ? undefined : guessLanguage(textOf(code))
          if (language) code.properties.className = [...classes, `language-${language}`]
          return
        }
      }
      node.children.forEach(visit)
    }
    visit(tree)
  }
}
