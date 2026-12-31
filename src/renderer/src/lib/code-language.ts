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

// rehype-highlight makes its own copy; this one only scores. Same grammars, same version.
const lowlight = createLowlight(common)
const GRAMMARS = lowlight.listLanguages()

/** Commands a line of shell usually starts with. Lower case only, so a sentence doesn't count. */
const COMMANDS = new Set(
  (
    'git gh pnpm npm npx yarn bun bunx deno node nvm brew cd ls mkdir rm rmdir cp mv touch cat echo ' +
    'printf curl wget chmod chown sudo ssh scp rsync docker kubectl pip pip3 pipx python python3 ' +
    'uv poetry conda cargo rustup cmake tar unzip zip grep rg sed awk xargs jq killall pkill ps ' +
    'lsof defaults launchctl xcode-select xcrun swift tsc tsx vitest jest pytest eslint prettier ' +
    'claude codex ln du df pwd wc tee apt apt-get dnf yum pacman gem rails rake mvn gradle dotnet ' +
    'terraform aws gcloud az vercel wrangler ffmpeg sh bash zsh fish ping dig nc sqlite3 psql gcc ' +
    'clang java xattr codesign pbcopy pbpaste mise ollama tmux systemctl'
  ).split(' '),
)

/**
 * Commands that are also English words, so a sentence can start with one ("make sure you restart
 * the server"). A line starting with one counts as shell only with something shell-like on it.
 */
const WORD_COMMANDS = new Set(
  (
    'make find open test set run go kill sort head tail source which env diff code bundle ' +
    'export security watch time less more read'
  ).split(' '),
)
/** A flag, a path (`.` too), a pipe, `&&`, a variable or a setting. */
const SHELL_LIKE = /(?:^|\s)(?:--?[\w-]|\.\.?(?:\s|$))|\/|\||&&|\$|=/

/** `$ ` or `% ` prompts, then `sudo` and `NAME=value` settings, before the command itself. */
const LEAD_IN = /^(?:[$%]\s+)?(?:sudo\s+)?(?:[A-Za-z_][A-Za-z0-9_]*=\S*\s+)*/
/** A line that only sets a variable, as in a script: `NODE_ENV=production`. */
const SETTING = /^(?:export\s+)?[A-Z_][A-Z0-9_]*=\S*$/

function isCommand(line: string): boolean {
  const rest = line.replace(LEAD_IN, '')
  const command = rest.split(/\s/)[0] ?? ''
  if (COMMANDS.has(command) || command.startsWith('./')) return true
  return WORD_COMMANDS.has(command) && SHELL_LIKE.test(rest.slice(command.length))
}

/**
 * Every line is a shell command, carries on the one before it or sets a variable, ignoring blanks
 * and comments, and at least one is a command.
 */
function isShell(lines: string[]): boolean {
  let carriesOn = false
  let commands = 0
  for (const line of lines) {
    if (!carriesOn) {
      if (isCommand(line)) commands++
      else if (!SETTING.test(line)) return false
    }
    carriesOn = /(?:\\|&&|\|\||\|)$/.test(line)
  }
  return commands > 0
}

const parses = (text: string): boolean => {
  if (!/^[[{]/.test(text)) return false
  try {
    JSON.parse(text)
    return true
  } catch {
    return false
  }
}

/** JSON, or JSON Lines (one object or array a line, as logs and APIs stream it). */
const isJson = (text: string, lines: string[]): boolean => parses(text) || (lines.length > 0 && lines.every(parses))

/** A Dockerfile, which highlight.js scores as SQL. There's no Dockerfile grammar to name instead. */
const isDockerfile = (text: string): boolean => /^FROM\s/.test(text)

/** A whole SVG picture, named as one so it gets the same preview as a block labelled svg. */
const isSvg = (text: string): boolean => /^(?:<\?xml[^>]*>\s*)?<svg[\s>][\s\S]*<\/svg>$/i.test(text)

/**
 * Whether a block CSS scored best on really looks like CSS: a `{` and a `name: value;` line. CSS
 * and SCSS score on any braces and colons, so Python came out as css (`print(p.name, …)` scored
 * css 6, Python 5).
 */
const looksLikeCss = (text: string): boolean => text.includes('{') && /^\s*[\w-]+\s*:\s*[^;{}]+;\s*$/m.test(text)

/** A JSX tag: a closing tag or a self-closing one. */
const JSX = /<\/[A-Za-z][\w.]*>|<[A-Za-z][\w.]*(?:\s[^<>]*)?\/>/
/** Types, as only TypeScript writes them. */
const TYPES =
  /:\s*(?:string|number|boolean|unknown|void|any|React\.\w+|[A-Z]\w*(?:<[^>]*>)?(?:\[\])?)\b|\binterface\s+\w|\btype\s+\w+\s*=|\bas\s+const\b|\{\s*\w+\??:\s*\w+/

/**
 * JavaScript or TypeScript with JSX in it is JSX or TSX: highlight.js knows both names (as the same
 * grammars), and the label then says what the code is. If it ever didn't, no guess.
 */
function withJsx(language: string, text: string): string | undefined {
  if (!JSX.test(text)) return language
  const name = language === 'typescript' || TYPES.test(text) ? 'tsx' : 'jsx'
  return lowlight.registered(name) ? name : undefined
}

/** The language a code block that names none is most likely in, or nothing if it's not clear. */
export function guessLanguage(code: string): string | undefined {
  const text = code.trim()
  if (!text) return undefined
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
  if (lines.length > 0 && isShell(lines)) return 'bash'
  if (isJson(text, lines)) return 'json'
  if (isDockerfile(text)) return undefined
  if (isSvg(text)) return 'svg'

  const scores = new Map(GRAMMARS.map((name) => [name, lowlight.highlight(name, text).data?.relevance ?? 0]))
  const top = Math.max(...scores.values())
  if (top < MIN_SCORE) return undefined
  const best = GRAMMARS.find((name) => scores.get(name) === top && LIKELY.has(name))
  if (!best) return undefined
  const family = familyOf(best)
  const rival = Math.max(0, ...GRAMMARS.filter((name) => !family.includes(name)).map((name) => scores.get(name)!))
  if (top - rival < minLead(top)) return undefined
  if (best === 'css' && !looksLikeCss(text)) return undefined
  return family.includes('javascript') ? withJsx(best, text) : best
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
