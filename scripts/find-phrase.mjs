// Finds every copy of a phrase, including copies wrapped onto the next line: docs and comments
// wrap at 100 columns, and a comment's next line starts with `*`, `//` or `#`, so grep, sed and
// Python's replace() miss them. Run it before a rename to list the copies, and after to check none
// is left.
//
//   node scripts/find-phrase.mjs "Paste back"            every tracked file
//   node scripts/find-phrase.mjs -i "paste back" src docs  only these paths, any case
//
// Prints file:line and the text found (a line break shows as ⏎). Exits 1 when there's none.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import console from 'node:console'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

/** The phrase as a pattern: between words, any spaces, line breaks and comment markers. */
export function phrasePattern(phrase, ignoreCase = false) {
  const gap = String.raw`(?:\s|\*(?!\/)|\/\/|#)*\s(?:\s|\*(?!\/)|\/\/|#)*`
  const words = phrase
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return new RegExp(words.join(gap), ignoreCase ? 'gi' : 'g')
}

/** Each copy in `text`: its line (from 1) and what it says, wrapped or not. */
export function findPhrase(text, phrase, ignoreCase = false) {
  const found = []
  for (const match of text.matchAll(phrasePattern(phrase, ignoreCase))) {
    const line = text.slice(0, match.index).split('\n').length
    found.push({ line, text: match[0], wrapped: match[0].includes('\n') })
  }
  return found
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  const ignoreCase = args[0] === '-i'
  if (ignoreCase) args.shift()
  const [phrase, ...paths] = args
  if (!phrase) {
    console.error('Usage: node scripts/find-phrase.mjs [-i] "phrase" [paths…]')
    process.exit(2)
  }
  const files = execFileSync('git', ['ls-files', '--', ...paths], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)
  let count = 0
  for (const file of files) {
    let text
    try {
      text = readFileSync(file, 'utf8')
    } catch {
      continue // a deleted or unreadable file
    }
    if (text.includes('\0')) continue // binary
    for (const hit of findPhrase(text, phrase, ignoreCase)) {
      count++
      console.log(`${file}:${hit.line}: ${hit.text.replace(/\n/g, ' ⏎ ')}${hit.wrapped ? '   (wrapped)' : ''}`)
    }
  }
  console.error(`${count} found`)
  process.exit(count ? 0 : 1)
}
