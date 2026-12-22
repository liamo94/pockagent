import { lstatSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

/**
 * Whether a shell command only reads files inside a folder (14.3), so a harness's command can run
 * without its card. Claude Code already runs plain reads on its own (`ls`, `cat a.ts`, `git log`);
 * since 2.1.347 it asks about one with shell syntax in it (`$`, a loop, a comment, `[ … ]`), since
 * `$(…)` can hide a command that does something. This reads the whole command, what's inside `$(…)`,
 * loops and `if`s included, and says yes only if every part is a program on the list below, used
 * in a way that only reads, on files inside the folder once links are followed (a repository can
 * hold a link to `~/.ssh`). Anything it doesn't follow asks, as before.
 */
export function readsOnly(command: string, folder: string): boolean {
  if (!command.trim() || command.length > 2000 || HIDDEN.test(command)) return false
  try {
    const reader = new Reader(command, folder)
    reader.list([])
    return reader.done()
  } catch (error) {
    if (error === ASK) return false
    throw error
  }
}

/** Characters that could hide what a command does on its card: controls, bidi and zero-width. */
// eslint-disable-next-line no-control-regex
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/

/** Thrown to stop reading: the command asks. */
const ASK = Symbol('ask')
const ask = (): never => {
  throw ASK
}

/**
 * A piece of a word: text as written (or a variable we know, like `$HOME`), a path we know is
 * inside the folder (a loop over `src/*.ts`, every match checked; `$(pwd)`), or something we can't
 * know. The paths another command prints are that: `$(git ls-files)` can list a link to anywhere.
 */
type Piece = { text: string } | 'inside' | 'unknown'
interface Word {
  pieces: Piece[]
  /** An unquoted `*`, `?` or `[`. */
  glob: boolean
  /** An unquoted `{a,b}` or `{1..3}`, which the shell makes into several words. */
  braces?: boolean
}

/** What a command prints, for `$(…)`: where it is (`pwd`), or anything. */
type Output = 'here' | 'other'

const text = (word: Word): string | undefined =>
  word.pieces.every((p) => typeof p === 'object')
    ? word.pieces.map((p) => (p as { text: string }).text).join('')
    : undefined

/** Programs whose arguments are never files: whatever they're given, they read nothing. */
const SAYS = new Set(['echo', 'printf', 'true', 'false', 'test', '[', 'basename', 'dirname', 'sleep', 'seq', 'tr'])

/** Programs that read the files they're given, and write nothing (but the flags in `WRITES`). */
const READS = new Set([
  'cat',
  'head',
  'tail',
  'wc',
  'nl',
  'file',
  'stat',
  'du',
  'cut',
  'cmp',
  'comm',
  'diff',
  'od',
  'hexdump',
  'strings',
  'md5',
  'md5sum',
  'shasum',
  'sha1sum',
  'sha256sum',
  'cksum',
  'column',
  'paste',
  'fold',
  'rev',
  'expand',
  'unexpand',
  'ls',
  'tree',
  'sort',
  'uniq',
  'grep',
  'egrep',
  'fgrep',
  'rg',
  'find',
  'realpath',
  'readlink',
])

/**
 * Flags that make a reader write, run something, follow links out of the folder, or read a list
 * of files from somewhere (`--files0-from`, `shasum -c`): short ones anywhere in a cluster, with
 * a value after them or not (`-rno`, `-oout.txt`, `-1R`); long ones however far they're shortened
 * (`--outp` is `--output`); find's by name.
 */
type Risky = { short?: string; long?: string[]; exact?: string[] }
const RISKY: Record<string, Risky> = {
  sort: { short: 'o', long: ['--output', '--compress-program', '--files0-from'] },
  tree: { short: 'ol', long: ['--fromfile'] },
  rg: { short: 'Lf', long: ['--pre', '--hostname-bin', '--follow', '--file'] },
  grep: { short: 'RSOf', long: ['--dereference-recursive', '--file'] },
  du: { short: 'L', long: ['--files0-from', '--dereference'] },
  wc: { long: ['--files0-from'] },
  ls: { short: 'L', long: ['--dereference'] },
  file: { short: 'Cf', long: ['--files-from'] },
  md5sum: { short: 'c', long: ['--check'] },
  find: {
    exact: [
      '-files0-from',
      '-exec',
      '-execdir',
      '-ok',
      '-okdir',
      '-delete',
      '-fprint',
      '-fprint0',
      '-fprintf',
      '-fls',
      '-L',
      '-follow',
    ],
  },
}
RISKY.egrep = RISKY.fgrep = RISKY.grep!
RISKY.sha1sum = RISKY.sha256sum = RISKY.shasum = RISKY.cksum = RISKY.md5sum!

/** Whether a flag is one of `risky`'s. */
function isRisky(flag: string, risky: Risky): boolean {
  if (risky.exact?.includes(flag)) return true
  if (flag.startsWith('--')) {
    const name = flag.split('=')[0]!
    return !!risky.long?.some((long) => name.startsWith(long) || (name.length > 2 && long.startsWith(name)))
  }
  const letters = /^-([A-Za-z0-9]*)/.exec(flag)?.[1] ?? ''
  return [...(risky.short ?? '')].some((c) => letters.includes(c))
}

/** grep's and rg's short flags that take a value: the rest of the cluster, or the next word. */
const SEARCH_VALUES: Record<string, string> = { grep: 'eABCmdD', rg: 'eABCmgtTMjE' }

/** grep's and rg's long flag whose next word is the pattern. */
const PATTERN_FLAGS = new Set(['--regexp'])

/** Flags whose next word is a value, not a file: `head -n 5`, `cut -d / -f 2`. */
const VALUES: Record<string, string[]> = {
  grep: ['-A', '-B', '-C', '-m', '-d', '-D'],
  rg: ['-A', '-B', '-C', '-m', '-g', '-t', '-T', '-M', '-j', '-E', '--glob', '--iglob', '--type', '--type-not'],
  head: ['-n', '-c'],
  tail: ['-n', '-c'],
  cut: ['-d', '-f', '-c', '-b'],
  sort: ['-t', '-k', '-S'],
  du: ['-d'],
  tree: ['-L', '-I', '-P'],
  uniq: ['-f', '-s'],
  paste: ['-d'],
  fold: ['-w'],
  nl: ['-s', '-w', '-b', '-v', '-i'],
  od: ['-t', '-N', '-j', '-A'],
  hexdump: ['-n', '-s', '-e'],
  strings: ['-n'],
  column: ['-s', '-c'],
  diff: ['-U', '-C', '--label'],
}
VALUES.egrep = VALUES.fgrep = VALUES.grep!

/** Git commands that only read. */
const GIT_READS = new Set([
  'status',
  'diff',
  'log',
  'show',
  'blame',
  'annotate',
  'ls-files',
  'ls-tree',
  'rev-parse',
  'rev-list',
  'shortlog',
  'describe',
  'grep',
  'cat-file',
  'merge-base',
  'show-ref',
  'name-rev',
  'diff-tree',
  'diff-files',
  'diff-index',
  'whatchanged',
  'count-objects',
  'check-ignore',
  'check-attr',
])

/** `git branch` and `git tag` flags that list, and those that let a name be a pattern to list by. */
const GIT_LISTS = new Set(['-a', '--all', '-r', '--remotes', '-v', '-vv', '--verbose', '--show-current', '--no-color'])
const GIT_LIST_BY = new Set(['-l', '--list', '--contains', '--no-contains', '--merged', '--no-merged', '--points-at'])

/** Git flags that write a file, run a program, or read patterns from a file anywhere. */
const GIT_RISKY: Risky = { short: 'Of', long: ['--output', '--ext-diff', '--open-files-in-pager', '--exec', '--file'] }

/** Variables that may be shown but not read from: they could be anywhere. Others could hold a key. */
const SHOWN = new Set(['USER', 'LOGNAME', 'SHELL', 'PATH', 'LANG', 'TERM', 'TMPDIR', 'OLDPWD', '?'])

/** Lower-case variables zsh reads: `path` is PATH, `cdpath` is where cd looks. */
const SHELL_READS = new Set(['path', 'cdpath', 'fpath', 'manpath', 'module_path', 'mailpath', 'fignore', 'psvar'])

const RESERVED = new Set(['then', 'do', 'done', 'fi', 'elif', 'else', 'esac', 'in', '}', '{', 'case', 'while'])
const RESERVED_TOO = new Set(['until', 'select', 'function', 'time', 'coproc', '[[', ']]'])

/** A flag's value that could be a file outside: `/…`, `~…` or with `..` in it. */
const LOOKS_LIKE_PATH = /^[/~]|(^|\/)\.\.(\/|$)/

/** A flag's value as a word, `~` and all. */
const pathWord = (value: string): Word => ({
  pieces: [{ text: value.startsWith('~') ? homedir() + value.slice(1) : value }],
  glob: false,
})

/** What bash splits an unquoted value at, or globs it by. */
const SPLITS = /[\s*?[]/

/** Where a command ends. */
const ENDS = /[\s;&|()<>`]/

class Reader {
  private i = 0
  private readonly folder: string
  /** Where it may be: the folder, and wherever a `cd` took it. */
  private readonly cwds: Set<string>
  /** Loop variables, as inside the folder or not known. */
  private readonly vars = new Map<string, 'inside' | 'unknown'>()

  constructor(
    private readonly s: string,
    folder: string,
  ) {
    this.folder = walk('/', resolve(folder))
    this.cwds = new Set([this.folder])
  }

  done(): boolean {
    this.blank()
    return this.i >= this.s.length
  }

  /**
   * Commands joined by `;`, `&&`, `||` and new lines, up to one of `stops` (a word like `done`) or
   * the `)` that closes `$(` or `(`. Says which stop ended it, and what the last command outputs.
   */
  list(stops: string[], close?: ')'): { stop?: string; output: Output } {
    let output: Output = 'other'
    let commands = 0
    for (;;) {
      this.blank(true)
      if (this.i >= this.s.length) {
        if (stops.length || close) ask()
        return { output }
      }
      if (close && this.s[this.i] === close) return { output: commands === 1 ? output : 'other' }
      const word = this.bare()
      if (word && stops.includes(word)) return { stop: word, output }
      output = this.pipeline()
      commands++
      this.blank()
      const op = this.s.slice(this.i, this.i + 2)
      if (op === '&&' || op === '||') this.i += 2
      else if (op === ';;' || op.startsWith('&')) ask()
      else if (this.s[this.i] === ';' || this.s[this.i] === '\n') this.i++
      else if (this.i < this.s.length && this.s[this.i] !== close) ask()
    }
  }

  /** Commands joined by `|`. */
  private pipeline(): Output {
    if (this.bare() === '!') this.i++
    let output = this.command()
    for (;;) {
      this.blank()
      if (this.s[this.i] !== '|' || this.s[this.i + 1] === '|') return output
      if (this.s[this.i + 1] === '&') ask()
      this.i++
      output = this.command()
    }
  }

  private command(): Output {
    this.blank()
    if (this.s[this.i] === '(') {
      this.i++
      const { output } = this.list([], ')')
      this.i++
      this.redirects()
      return output
    }
    const word = this.bare()
    if (word === 'for') return this.loop()
    if (word === 'if') return this.branch()
    if (word && (RESERVED.has(word) || RESERVED_TOO.has(word))) ask()
    return this.simple()
  }

  /** `for f in …; do …; done`: `$f` is inside the folder if everything it goes through is. */
  private loop(): Output {
    this.i += 3
    this.blank()
    const name = /^[A-Za-z_]\w*/.exec(this.s.slice(this.i))?.[0] ?? ask()
    // Not one the shell reads, like PATH (zsh's `path`): `for PATH in .` would run the folder's `ls`.
    if (!/^[a-z_][a-z0-9_]*$/.test(name) || SHELL_READS.has(name)) ask()
    this.i += name.length
    this.blank()
    if (this.bare() !== 'in') ask()
    this.i += 2
    let inside = true
    for (;;) {
      this.blank()
      const c = this.s[this.i]
      if (c === ';' || c === '\n') break
      if (c === undefined || ENDS.test(c)) ask()
      const word = this.word()
      if (!this.inside(word)) inside = false
    }
    this.i++
    this.vars.set(name, inside ? 'inside' : 'unknown')
    this.expect('do')
    this.list(['done'])
    this.i += 4
    this.redirects()
    return 'other'
  }

  /** `if …; then …; elif …; else …; fi`. */
  private branch(): Output {
    this.i += 2
    for (;;) {
      if (this.list(['then']).stop !== 'then') ask()
      this.i += 4
      const { stop } = this.list(['elif', 'else', 'fi'])
      this.i += stop!.length
      if (stop === 'fi') break
      if (stop === 'else') {
        this.list(['fi'])
        this.i += 2
        break
      }
    }
    this.redirects()
    return 'other'
  }

  private expect(keyword: string): void {
    this.blank(true)
    if (this.bare() !== keyword) ask()
    this.i += keyword.length
  }

  /** A program and its words, with redirects among them. */
  private simple(): Output {
    const words: Word[] = []
    for (;;) {
      this.blank()
      const c = this.s[this.i]
      if (c === undefined || /[;&|()\n]/.test(c)) break
      if (!this.s.startsWith('<(', this.i) && this.redirect()) continue
      const at = this.i
      const word = this.word()
      // A variable set before the program (`PATH=. ls`) could change what runs.
      if (!words.length && /^[A-Za-z_]\w*=/.test(this.s.slice(at))) ask()
      words.push(word)
    }
    if (!words.length) ask()
    return this.program(words)
  }

  private program(words: Word[]): Output {
    const name = text(words[0]!)
    if (!name || (words[0]!.glob && name !== '[') || name.includes('/')) return ask()
    const args = words.slice(1)
    // `printf -v PATH .` sets a variable the shell reads.
    if (name === 'printf' && args[0] && (text(args[0]) ?? '-').startsWith('-')) ask()
    if (SAYS.has(name)) return 'other'
    // Where it is, which is inside.
    if (name === 'pwd') return 'here'
    if (name === 'date') {
      if (!args.every((a) => /^(\+|-u$|-R$|-I)/.test(text(a) ?? ''))) ask()
      return 'other'
    }
    if (name === 'cd') return this.cd(args)
    if (name === 'git') return this.git(args)
    if (!READS.has(name)) return ask()
    this.reads(name, args)
    return 'other'
  }

  /** A reader's words: no risky flag, and every file inside the folder. */
  private reads(name: string, args: Word[]): void {
    const writes = RISKY[name]
    let ended = false
    for (const arg of args) {
      const flag = !ended && text(arg)?.startsWith('-') && text(arg) !== '-' ? text(arg)! : undefined
      if (flag === '--') ended = true
      if (flag && writes && isRisky(flag, writes)) ask()
    }
    const files = this.positionals(name, args)
    // `uniq in out` writes out.
    if (name === 'uniq' && files.length > 1) ask()
    for (const arg of files) if (!this.inside(arg)) ask()
    // diff given folders reads the files in them, through their links.
    if (name === 'diff' && files.some((arg) => this.folderArg(arg))) ask()
  }

  /** Whether a word could be a folder, from anywhere it may be. */
  private folderArg(word: Word): boolean {
    const path = text(word)
    if (path === undefined || word.glob) return true
    return [...this.cwds].some((cwd) => isFolder(walk(cwd, path)))
  }

  /**
   * The words that are files: not flags, not grep's pattern or a flag's value, not find's tests.
   * `--x=value` checks the value, which may be a file.
   */
  private positionals(name: string, args: Word[]): Word[] {
    const files: Word[] = []
    const searches = name === 'grep' || name === 'egrep' || name === 'fgrep' || name === 'rg'
    let pattern = searches
    let ended = false
    for (let k = 0; k < args.length; k++) {
      const arg = args[k]!
      const flag = text(arg)
      if (!ended && flag === '--') {
        ended = true
        continue
      }
      if (!ended && flag?.startsWith('-') && flag !== '-') {
        // find's options before its folders (`find -L src`), then its tests, which aren't files.
        if (name === 'find') {
          if (!files.length && /^-[HPEXdsx]$/.test(flag)) continue
          break
        }
        const eq = flag.indexOf('=')
        if (flag.startsWith('--') && eq > 0) {
          const value = flag.slice(eq + 1)
          if (LOOKS_LIKE_PATH.test(value)) files.push(pathWord(value))
          if (PATTERN_FLAGS.has(flag.slice(0, eq))) pattern = false
          continue
        }
        if (searches && !flag.startsWith('--')) {
          // A cluster like `-ie.` or `-A3`: a flag that takes a value takes the rest of it, or
          // the next word. `-e` gives the pattern, so the first word left is a file.
          const takes = SEARCH_VALUES[name === 'rg' ? 'rg' : 'grep']!
          const letters = flag.slice(1)
          const at = [...letters].findIndex((c) => takes.includes(c))
          if (at >= 0) {
            if (letters[at] === 'e') pattern = false
            if (at === letters.length - 1) k++
          }
        } else if (searches && PATTERN_FLAGS.has(flag)) {
          pattern = false
          k++
        } else if (VALUES[name]?.includes(flag)) k++
        continue
      }
      if (name === 'find' && flag && /^[(!]/.test(flag)) break
      if (pattern) {
        pattern = false
        continue
      }
      files.push(arg)
    }
    return files
  }

  /** `cd` somewhere inside the folder; after it, a path must be inside from there too. */
  private cd(args: Word[]): Output {
    const where = args.filter((a) => !/^-[LP]$/.test(text(a) ?? ''))
    const to = where.length === 1 ? text(where[0]!) : undefined
    if (to === undefined || to === '-' || where[0]!.glob || !this.inside(where[0]!)) return ask()
    for (const cwd of [...this.cwds]) this.cwds.add(walk(cwd, to))
    // Each `cd` could be from each place before it: past a few, it asks rather than walk them all.
    if (this.cwds.size > MOST_PLACES) ask()
    return 'other'
  }

  /** Git's reading commands, and `branch`, `tag`, `stash`, `remote` and `worktree` only to list. */
  private git(args: Word[]): Output {
    const words = args.map((a) => text(a))
    let k = 0
    while (words[k] === '--no-pager' || words[k] === '-P' || words[k] === '--no-optional-locks') k++
    const sub = words[k]
    const rest = words.slice(k + 1)
    if (!sub) ask()
    if (rest.some((w) => w?.startsWith('-') && isRisky(w, GIT_RISKY))) ask()
    // Its files, and a flag's value that reads like a path (`--contents=/etc/hosts`).
    const files = args.slice(k + 1).flatMap((arg): Word[] => {
      const word = text(arg)
      if (!word?.startsWith('-')) return [arg]
      const value = word.includes('=') ? word.slice(word.indexOf('=') + 1) : ''
      return LOOKS_LIKE_PATH.test(value) ? [pathWord(value)] : []
    })
    const listsOnly = (): boolean => {
      const by = rest.some((w) => w !== undefined && GIT_LIST_BY.has(w.split('=')[0]!))
      return rest.every(
        (w) =>
          w !== undefined &&
          (GIT_LISTS.has(w) ||
            GIT_LIST_BY.has(w.split('=')[0]!) ||
            /^--(sort|format|color)(=|$)/.test(w) ||
            /^-n\d*$/.test(w) ||
            (by && !w.startsWith('-'))),
      )
    }
    if (GIT_READS.has(sub!)) {
      for (const file of files) if (!this.inside(file)) ask()
      return 'other'
    }
    if ((sub === 'branch' || sub === 'tag') && listsOnly()) return 'other'
    if (sub === 'stash' && (rest[0] === 'list' || rest[0] === 'show')) return 'other'
    if (sub === 'remote' && (rest.every((w) => w === '-v' || w === '--verbose') || rest[0] === 'get-url'))
      return 'other'
    if (sub === 'worktree' && rest[0] === 'list') return 'other'
    if (sub === 'reflog' && (rest.length === 0 || rest[0] === 'show')) return 'other'
    return ask()
  }

  /**
   * Whether a word, as a path, is inside the folder, from everywhere it may be, once links are
   * followed. A glob, every file it matches. `/dev/null` is.
   */
  private inside(word: Word): boolean {
    if (word.braces || word.pieces.includes('unknown')) return false
    // A path we know is inside, as it is: `$f/x` could be through a link.
    if (word.pieces.includes('inside')) return word.pieces.length === 1
    const path = text(word)!
    if (path === '/dev/null' || path === '-' || /^\/dev\/(fd\/\d+|stdin)$/.test(path)) return true
    // `.*` can match `..`.
    if (word.glob && /(^|\/)\.[*?[]/.test(path)) return false
    for (const cwd of this.cwds) {
      const where = word.glob ? matches(cwd, path, this.folder) : walk(cwd, path)
      if (!where || !within(this.folder, where)) return false
    }
    return true
  }

  /** `>&2`, `2>/dev/null`, `< file`: nothing written but to nowhere, and a file read from inside. */
  private redirect(): boolean {
    const m = /^(\d*)(>>|>&|>\||&>>|&>|>|<<<|<<|<&|<>|<)/.exec(this.s.slice(this.i))
    if (!m) return false
    this.i += m[0].length
    const op = m[2]!
    if (op === '<<' || op === '<<<' || op === '<>' || op === '>|') ask()
    if (op === '>&' || op === '<&') {
      // `>&1x` is `&> 1x`, a file.
      const to = /^(\d+|-)(?=$|[\s;&|()<>])/.exec(this.s.slice(this.i))?.[0] ?? ask()
      this.i += to.length
      return true
    }
    this.blank()
    const target = this.word()
    if (op === '<' ? !this.inside(target) : text(target) !== '/dev/null') ask()
    return true
  }

  private redirects(): void {
    for (;;) {
      this.blank()
      if (!this.redirect()) return
    }
  }

  /** A keyword at this point, if one's here unquoted: `for`, `done`, `!`. */
  private bare(): string | undefined {
    const m = /^(?:[A-Za-z_][\w-]*|!|\{|\}|\[\[|\]\])(?=$|[\s;&|()<>])/.exec(this.s.slice(this.i))
    return m?.[0]
  }

  /** Spaces, a `\` before a new line, and a `#` comment; new lines too between commands. */
  private blank(lines = false): void {
    for (;;) {
      const c = this.s[this.i]
      if (c === ' ' || c === '\t' || (lines && c === '\n')) this.i++
      else if (c === '\\' && this.s[this.i + 1] === '\n') this.i += 2
      else if (c === '#') while (this.i < this.s.length && this.s[this.i] !== '\n') this.i++
      else return
    }
  }

  /** One word, its quotes taken off and its variables and `$(…)` read. */
  private word(): Word {
    const start = this.i
    const pieces: Piece[] = []
    let glob = false
    const add = (t: string): void => {
      const last = pieces.at(-1)
      if (typeof last === 'object') last.text += t
      else pieces.push({ text: t })
    }
    // zsh's `=ls`, which is `/bin/ls`.
    if (this.s[this.i] === '=' && this.s[this.i + 1] !== undefined && !ENDS.test(this.s[this.i + 1]!)) ask()
    if (this.s[this.i] === '~') {
      this.i++
      if (this.s[this.i] !== undefined && !ENDS.test(this.s[this.i]!) && this.s[this.i] !== '/') ask()
      add(homedir())
    }
    if (this.s.startsWith('<(', this.i) || this.s.startsWith('>(', this.i)) {
      if (this.s[this.i] === '>') ask()
      this.i += 2
      this.list([], ')')
      this.i++
      add('/dev/fd/63')
    }
    let braces = false
    for (;;) {
      const c = this.s[this.i]
      if (c === undefined || ENDS.test(c)) break
      this.i++
      if (c === '\\') {
        const next = this.s[this.i++]
        if (next === undefined) ask()
        if (next !== '\n') add(next!)
      } else if (c === "'") {
        const end = this.s.indexOf("'", this.i)
        if (end < 0) ask()
        add(this.s.slice(this.i, end))
        this.i = end + 1
      } else if (c === '"') {
        this.quoted(pieces, add)
      } else if (c === '$') {
        this.dollar(pieces, add, false)
      } else {
        if (c === '*' || c === '?' || c === '[') glob = true
        if (c === '{' && /^[^}\s]*(,|\.\.)/.test(this.s.slice(this.i))) braces = true
        add(c)
      }
    }
    if (this.s[this.i] === '`') {
      // A word may go on into a backquoted command.
      this.i++
      pieces.push(this.backquoted(false))
      const rest = this.s[this.i] !== undefined && !ENDS.test(this.s[this.i]!) ? this.word() : undefined
      if (rest) pieces.push(...rest.pieces)
    }
    // Something else that ends a word, like a non-breaking space.
    if (this.i === start) ask()
    return { pieces, glob, ...(braces && { braces }) }
  }

  private quoted(pieces: Piece[], add: (t: string) => void): void {
    for (;;) {
      const c = this.s[this.i++]
      if (c === undefined) ask()
      if (c === '"') return
      if (c === '\\' && /[$`"\\\n]/.test(this.s[this.i] ?? '')) add(this.s[this.i++]!)
      else if (c === '$') this.dollar(pieces, add, true)
      else if (c === '`') pieces.push(this.backquoted(true))
      else add(c!)
    }
  }

  /**
   * `$NAME`, `${NAME}`, `$(…)`; anything else asks. Unquoted, bash splits what it gives at spaces
   * and globs it again, so a path is only known when it has neither.
   */
  private dollar(pieces: Piece[], add: (t: string) => void, quoted: boolean): void {
    const rest = this.s.slice(this.i)
    if (rest.startsWith('((')) ask()
    if (rest.startsWith('(')) {
      this.i++
      const { output } = this.list([], ')')
      this.i++
      pieces.push(output === 'here' ? this.here(quoted) : 'unknown')
      return
    }
    const m = /^(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*)|(\?))/.exec(rest)
    if (!m) {
      if (rest === '' || /^[\s"]/.test(rest)) return add('$')
      return ask()
    }
    this.i += m[0].length
    const name = m[1] ?? m[2] ?? m[3]!
    const loop = this.vars.get(name)
    const known = (value: string): void => (quoted || !SPLITS.test(value) ? add(value) : void pieces.push('unknown'))
    if (loop) pieces.push(quoted ? loop : 'unknown')
    else if (name === 'HOME') known(homedir())
    else if (name === 'PWD') {
      if (this.cwds.size === 1) known([...this.cwds][0]!)
      else pieces.push(this.here(quoted))
    } else if (SHOWN.has(name)) pieces.push('unknown')
    else ask()
  }

  /** Where it is (`$(pwd)`): inside, unless unquoted and bash would split it. */
  private here(quoted: boolean): Piece {
    return quoted || ![...this.cwds].some((cwd) => SPLITS.test(cwd)) ? 'inside' : 'unknown'
  }

  /** A `` `…` `` command, read as `$(…)` is. */
  private backquoted(quoted: boolean): Piece {
    let inner = ''
    for (;;) {
      const c = this.s[this.i++]
      if (c === undefined) ask()
      if (c === '`') break
      if (c === '\\' && /[`$\\]/.test(this.s[this.i] ?? '')) inner += this.s[this.i++]
      else inner += c
    }
    const reader = new Reader(inner, this.folder)
    for (const cwd of this.cwds) reader.cwds.add(cwd)
    for (const [name, kind] of this.vars) reader.vars.set(name, kind)
    const { output } = reader.list([])
    if (!reader.done()) ask()
    return output === 'here' ? this.here(quoted) : 'unknown'
  }
}

const within = (folder: string, path: string): boolean => {
  const rel = relative(folder, path)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

/**
 * Where a path really goes, from `cwd`, a step at a time as the Mac does: a link to where it
 * points, then `..` from there (so `link/../x` is beside where the link goes, not beside the link).
 */
function walk(cwd: string, path: string): string {
  let at = isAbsolute(path) ? '/' : cwd
  for (const part of path.split('/')) {
    if (!part || part === '.') continue
    at = part === '..' ? dirname(at) : real(join(at, part))
  }
  return at
}

const real = (path: string): string => {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

/** The most places a command's `cd`s may leave it, before it asks. */
const MOST_PLACES = 8

/** The most files a glob may match, folders it goes through included, before it asks instead. */
const MOST_MATCHES = 5000

/**
 * Where a glob goes: the folder it starts from if every file it matches, once links are followed,
 * is inside `folder` (so only that needs checking), else outside, or null when there are too many
 * or it goes up (`*\/..`). One that matches nothing is passed on as written, which reads nothing.
 */
function matches(cwd: string, pattern: string, folder: string): string | null {
  const parts = pattern.split('/')
  const first = parts.findIndex((p) => /[*?[]/.test(p))
  if (first < 0) return walk(cwd, pattern)
  const base = walk(cwd, parts.slice(0, first).join('/') || (isAbsolute(pattern) ? '/' : '.'))
  let left = MOST_MATCHES
  const go = (dir: string, rest: string[]): boolean => {
    if (!within(folder, dir) || --left < 0) return false
    const [part, ...more] = rest
    if (part === undefined) return true
    if (part === '' || part === '.') return go(dir, more)
    if (part === '..') return false
    if (!/[*?[]/.test(part)) return go(real(join(dir, part)), more)
    let names: string[]
    try {
      if (!statSync(dir).isDirectory()) return true
      names = readdirSync(dir)
    } catch {
      return true
    }
    // `**` (zsh's any folders down) goes on from here too.
    if (part === '**' && !go(dir, more)) return false
    const re = globPart(part)
    for (const name of names) {
      if (!re.test(name)) continue
      const path = join(dir, name)
      const to = real(path)
      if (!within(folder, to)) return false
      if (part === '**' && isFolder(path) && !go(to, rest)) return false
      if (more.length && isFolder(to) && !go(to, more)) return false
      if (--left < 0) return false
    }
    return true
  }
  return go(base, parts.slice(first)) ? base : null
}

const isFolder = (path: string): boolean => {
  try {
    return lstatSync(path).isDirectory() || statSync(path).isDirectory()
  } catch {
    return false
  }
}

/** One part of a glob as a pattern: `*`, `?`, `[a-z]` and `[!a]`; dot files match too. */
function globPart(part: string): RegExp {
  let source = ''
  for (let k = 0; k < part.length; k++) {
    const c = part[k]!
    if (c === '*') source += '.*'
    else if (c === '?') source += '.'
    else if (c === '[') {
      const end = part.indexOf(']', k + 2)
      if (end < 0) {
        source += '\\['
        continue
      }
      const inner = part
        .slice(k + 1, end)
        .replace(/^!/, '^')
        .replace(/\\/g, '\\\\')
      source += `[${inner}]`
      k = end
    } else source += c.replace(/[.+^${}()|\\\]]/g, '\\$&')
  }
  try {
    return new RegExp(`^${source}$`)
  } catch {
    return /.*/
  }
}
