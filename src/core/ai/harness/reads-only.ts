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
  // Not in your home folder itself, or one above it, where "inside" would be ~/.ssh too (as edits).
  const home = walk('/', homedir())
  if (within(walk('/', resolve(folder)), home)) return false
  try {
    const reader = new Reader(command, folder)
    reader.list([])
    return reader.done()
  } catch {
    // ASK, or anything it couldn't read (a command nested too deep): asking is always safe.
    return false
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
  /**
   * A glob it can't check: one mixed with quotes or `\` (`\[` is no class), `[[:alpha:]]`, zsh's
   * `***` (which follows links), or with extendedglob on, `^x` and `x#`.
   */
  odd?: boolean
  /** Where an unquoted `~` comes after the start: with extendedglob, `a~b` is `a` but not `b`. */
  but?: number
}

/** What a command prints, for `$(…)`: where it is (`pwd`), or anything. */
type Output = 'here' | 'other'

const text = (word: Word): string | undefined =>
  word.pieces.every((p) => typeof p === 'object')
    ? word.pieces.map((p) => (p as { text: string }).text).join('')
    : undefined

/**
 * A word that stays one word, as written: no glob, braces or `$(…)` the shell could turn into
 * other words, files or flags (`grep {root,/etc/passwd}`, `rg $(echo --pre=sh) x`).
 */
const plain = (word: Word | undefined): boolean =>
  word !== undefined && text(word) !== undefined && !word.glob && !word.braces && !word.odd

/** Programs whose arguments are never files: whatever they're given, they read nothing. */
const SAYS = new Set(['echo', 'printf', 'true', 'false', 'test', '[', 'basename', 'dirname', 'seq', 'tr'])

/**
 * Programs that read the files they're given and write nothing, each with the flags it may have.
 * A flag not listed asks: listing what's allowed, rather than what isn't, is what makes this hold
 * (two reviews found flags missing from a list of risky ones each time).
 */
interface Spec {
  /** Short flags that take nothing: any cluster of them goes. */
  flags?: string
  /** Short flags that take a value: the rest of the cluster, or the next word. */
  values?: string
  /** Long flags. One ending in `=` takes a value, after `=` or as the next word. */
  long?: string[]
  /** `-5` for `-n 5`. */
  count?: true
}

const GREP: Spec = {
  flags: 'rinlLcvwxohHEFsqIa',
  values: 'eABCmdD',
  long: [
    '--include=',
    '--exclude=',
    '--exclude-dir=',
    '--color',
    '--color=',
    '--colour',
    '--colour=',
    '--line-number',
    '--ignore-case',
    '--recursive',
    '--files-with-matches',
    '--files-without-match',
    '--count',
    '--invert-match',
    '--word-regexp',
    '--line-regexp',
    '--only-matching',
    '--no-filename',
    '--with-filename',
    '--extended-regexp',
    '--fixed-strings',
    '--quiet',
    '--silent',
    '--no-messages',
    '--text',
    '--max-count=',
    '--context=',
    '--after-context=',
    '--before-context=',
    '--regexp=',
    '--binary-files=',
  ],
}

const SPECS: Record<string, Spec> = {
  cat: { flags: 'benstuvAET' },
  head: { flags: 'qv', values: 'nc', long: ['--lines=', '--bytes='], count: true },
  tail: { flags: 'qvr', values: 'nc', long: ['--lines=', '--bytes='], count: true },
  wc: { flags: 'lwcmL', long: ['--lines', '--words', '--bytes', '--chars'] },
  grep: GREP,
  egrep: GREP,
  fgrep: GREP,
  rg: {
    flags: 'inlcvwoHNSuUFxaqp.',
    values: 'eABCmgtTMjEr',
    long: [
      '--glob=',
      '--iglob=',
      '--type=',
      '--type-not=',
      '--hidden',
      '--no-ignore',
      '--no-ignore-vcs',
      '--files',
      '--files-with-matches',
      '--files-without-match',
      '--count',
      '--count-matches',
      '--line-number',
      '--no-line-number',
      '--heading',
      '--no-heading',
      '--color=',
      '--smart-case',
      '--ignore-case',
      '--case-sensitive',
      '--fixed-strings',
      '--word-regexp',
      '--line-regexp',
      '--invert-match',
      '--only-matching',
      '--multiline',
      '--multiline-dotall',
      '--column',
      '--json',
      '--vimgrep',
      '--trim',
      '--stats',
      '--passthru',
      '--with-filename',
      '--no-filename',
      '--no-messages',
      '--type-list',
      '--max-count=',
      '--context=',
      '--after-context=',
      '--before-context=',
      '--max-depth=',
      '--max-filesize=',
      '--sort=',
      '--sortr=',
      '--regexp=',
      '--replace=',
    ],
  },
  ls: {
    flags: 'aAlhRrtS1dFGpcuUiknmsx@eOTw',
    long: ['--color', '--color=', '--all', '--almost-all', '--human-readable', '--group-directories-first'],
  },
  sort: {
    flags: 'nrufbdhgiMVsc',
    values: 'ktS',
    long: [
      '--numeric-sort',
      '--reverse',
      '--unique',
      '--human-numeric-sort',
      '--version-sort',
      '--ignore-case',
      '--key=',
      '--field-separator=',
    ],
  },
  uniq: { flags: 'cdiuD', values: 'fs', long: ['--count', '--repeated', '--unique', '--ignore-case'] },
  cut: { flags: 'sn', values: 'dfcb', long: ['--delimiter=', '--fields=', '--characters=', '--bytes='] },
  diff: {
    flags: 'uqbBiwyatN',
    values: 'UC',
    long: [
      '--color',
      '--color=',
      '--brief',
      '--unified',
      '--unified=',
      '--text',
      '--ignore-all-space',
      '--ignore-space-change',
      '--side-by-side',
      '--suppress-common-lines',
    ],
  },
  du: { flags: 'shackm', values: 'd', long: ['--max-depth=', '--summarize', '--human-readable'] },
}

/** find's tests and actions that only look, those that take a value, and its operators. */
const FIND_TESTS = new Set(['-print', '-print0', '-prune', '-empty', '-true', '-false', '-xdev', '-mount', '-readable'])
const FIND_TAKES = new Set([
  '-name',
  '-iname',
  '-path',
  '-ipath',
  '-wholename',
  '-iwholename',
  '-regex',
  '-iregex',
  '-type',
  '-maxdepth',
  '-mindepth',
  '-size',
  '-mtime',
  '-mmin',
  '-atime',
  '-amin',
  '-ctime',
  '-cmin',
  '-newer',
  '-perm',
  '-user',
  '-group',
  '-links',
])
const FIND_OPS = new Set(['(', ')', '!', ',', '-not', '-and', '-or', '-a', '-o'])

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

/**
 * Git flags that write a file, run a program, read patterns from a file, or read outside the
 * repository: short ones anywhere in a cluster, long ones however far they're shortened.
 */
const GIT_RISKY = {
  short: 'Of',
  long: ['--output', '--ext-diff', '--open-files-in-pager', '--exec', '--file', '--no-index'],
}

/** Git's short flags that only change what it shows, with a number after them at most. */
const GIT_SHORT = /^-(\d+|[abcdeihklmnopqrstuvwzCEFHIMUW]+\d*)$/

/** Whether a git flag is one of `GIT_RISKY`'s. */
function gitRisky(flag: string): boolean {
  if (flag.startsWith('--')) {
    const name = flag.split('=')[0]!
    return GIT_RISKY.long.some((long) => name.startsWith(long) || (name.length > 2 && long.startsWith(name)))
  }
  const letters = /^-([A-Za-z0-9]*)/.exec(flag)?.[1] ?? ''
  return [...GIT_RISKY.short].some((c) => letters.includes(c))
}

/** Variables that may be shown but not read from: they could be anywhere. Others could hold a key. */
const SHOWN = new Set(['USER', 'LOGNAME', 'SHELL', 'PATH', 'LANG', 'TERM', 'TMPDIR', 'OLDPWD', '?'])

/** Lower-case variables zsh reads: `path` is PATH, `cdpath` is where cd looks. */
const SHELL_READS = new Set(['path', 'cdpath', 'fpath', 'manpath', 'module_path', 'mailpath', 'fignore', 'psvar'])

const RESERVED = new Set(['then', 'do', 'done', 'fi', 'elif', 'else', 'esac', 'in', '}', '{', 'case', 'while'])
const RESERVED_TOO = new Set(['until', 'select', 'function', 'time', 'coproc', '[[', ']]'])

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
  /** Whether anything has run yet: a `cd` only goes first (`cd src && …`). */
  private started = false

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
      this.started = true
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
    this.started = true
    this.blank()
    const name = /^[A-Za-z_]\w*/.exec(this.s.slice(this.i))?.[0] ?? ask()
    // Not one the shell reads, like PATH (zsh's `path`): `for PATH in .` would run the folder's `ls`.
    if (!/^[a-z_][a-z0-9_]*$/.test(name) || SHELL_READS.has(name)) ask()
    // One name, one loop: `$f` is known only inside the loop that set it, which may never run.
    if (this.vars.has(name)) ask()
    this.i += name.length
    this.blank()
    if (this.bare() !== 'in') ask()
    this.i += 2
    let inside = true
    let words = 0
    for (;;) {
      this.blank()
      const c = this.s[this.i]
      if (c === ';' || c === '\n') break
      if (c === undefined || ENDS.test(c)) ask()
      const word = this.word()
      words++
      if (!this.inside(word)) inside = false
    }
    this.i++
    this.vars.set(name, inside && words > 0 ? 'inside' : 'unknown')
    this.expect('do')
    this.list(['done'])
    this.i += 4
    this.vars.delete(name)
    this.redirects()
    return 'other'
  }

  /** `if …; then …; elif …; else …; fi`. */
  private branch(): Output {
    this.i += 2
    this.started = true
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
    if (SAYS.has(name) || name === 'pwd' || name === 'date') {
      if (name === 'date' && !args.every((a) => /^(\+|-u$|-R$|-I)/.test(text(a) ?? ''))) ask()
      this.started = true
      // Where it is, which is inside.
      return name === 'pwd' ? 'here' : 'other'
    }
    if (name === 'cd') return this.cd(args)
    // Braces make several words of one, and one of them could be a flag (`--{stat,output=x}`).
    if (args.some((a) => a.braces || a.odd)) ask()
    this.started = true
    if (name === 'git') return this.git(args)
    if (name === 'find') return this.find(args)
    const spec = SPECS[name]
    if (!spec) return ask()
    this.reads(name, spec, args)
    return 'other'
  }

  /** A reader's words: only flags it may have, and every file inside the folder. */
  private reads(name: string, spec: Spec, args: Word[]): void {
    const files = this.files(name, spec, args)
    // `uniq in out` writes out, and a glob could be two files.
    if (name === 'uniq' && (files.length > 1 || files.some((f) => f.glob))) ask()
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
   * The words that are files, once its flags are read by `spec` (one it doesn't list asks). For
   * grep and rg, the first is the pattern, unless `-e`, `--regexp` or `--files` gave it, wherever
   * that comes: they read flags after the pattern too.
   */
  private files(name: string, spec: Spec, args: Word[]): Word[] {
    const files: Word[] = []
    let pattern = name === 'grep' || name === 'egrep' || name === 'fgrep' || name === 'rg'
    let ended = false
    for (let k = 0; k < args.length; k++) {
      const arg = args[k]!
      const flag = text(arg)
      if (ended || flag === undefined || !flag.startsWith('-') || flag === '-') {
        files.push(arg)
        continue
      }
      if (!plain(arg)) return ask()
      if (flag === '--') {
        ended = true
        continue
      }
      if (flag.startsWith('--')) {
        const eq = flag.indexOf('=')
        const long = eq < 0 ? flag : flag.slice(0, eq)
        if (eq < 0 && spec.long?.includes(long)) {
          if (long === '--files' || long === '--type-list') pattern = false
          continue
        }
        if (!spec.long?.includes(`${long}=`)) return ask()
        if (long === '--regexp') pattern = false
        if (eq < 0 && !plain(args[++k])) return ask()
        continue
      }
      if (spec.count && /^-\d+$/.test(flag)) continue
      const letters = flag.slice(1)
      for (let c = 0; c < letters.length; c++) {
        const letter = letters[c]!
        if (spec.flags?.includes(letter)) continue
        if (!spec.values?.includes(letter)) return ask()
        if (letter === 'e') pattern = false
        // A value in the next word is skipped, so it must be what it looks like.
        if (c === letters.length - 1 && !plain(args[++k])) return ask()
        break
      }
    }
    if (!pattern) return files
    if (!plain(files[0])) return ask()
    return files.slice(1)
  }

  /** find: its folders inside, then only tests that look, and no option before them (`-L`). */
  private find(args: Word[]): Output {
    let k = 0
    for (; k < args.length; k++) {
      const word = text(args[k]!)
      if (word !== undefined && /^[-(!)]/.test(word)) break
      if (!this.inside(args[k]!)) ask()
    }
    for (; k < args.length; k++) {
      const word = text(args[k]!)
      if (word === undefined) return ask()
      if (FIND_OPS.has(word) || FIND_TESTS.has(word)) continue
      if (!FIND_TAKES.has(word) || ++k >= args.length) return ask()
    }
    return 'other'
  }

  /**
   * `cd` first, to a folder inside written as it is (`cd src && …`): after it, a path must be inside
   * from there and from the folder, in case it failed. Not after anything else has run, nor with
   * `..` in it, where the shell's `cd` goes back along the link and the Mac doesn't.
   */
  private cd(args: Word[]): Output {
    const to = args.length === 1 ? text(args[0]!) : undefined
    if (this.started || to === undefined || args[0]!.glob || args[0]!.braces) return ask()
    if (to.startsWith('-') || /(^|\/)\.\.(\/|$)/.test(to) || !this.inside(args[0]!)) return ask()
    // `cd src` could go by CDPATH (or zsh's `cdablevars`) anywhere; `./src` and `/…/src` can't.
    if (!to.startsWith('./') && !to.startsWith('/')) return ask()
    this.started = true
    this.cwds.add(walk(this.folder, to))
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
    // Only where the folder is the repository's top: in a folder inside a bigger one, git reads
    // the rest of it (`git show HEAD:../.env`, a whole-repository `git diff`).
    if (!exists(join(this.folder, '.git'))) ask()
    // Short flags from a list, with a count after them at most (`-n5`, `-U3`): not `-S<file>`.
    if (rest.some((w) => w !== undefined && /^-[^-]/.test(w) && !GIT_SHORT.test(w))) ask()
    if (rest.some((w) => w?.startsWith('-') && gitRisky(w))) ask()
    // Its files, and every flag's value as one (`--contents=link` could go outside).
    const files = args.slice(k + 1).flatMap((arg): Word[] => {
      const word = text(arg)
      if (!word?.startsWith('-')) return [arg]
      return word.includes('=') ? [pathWord(word.slice(word.indexOf('=') + 1))] : []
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
    if (word.braces || word.odd || word.pieces.includes('unknown')) return false
    // `a~b` with extendedglob is what `a` matches.
    if (word.but !== undefined && text(word) !== undefined) {
      const before = { pieces: [{ text: text(word)!.slice(0, word.but) }], glob: true }
      if (!this.inside(before)) return false
    }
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
      this.started = true
      this.list([], ')')
      this.i++
      add('/dev/fd/63')
    }
    let braces = false
    let odd = false
    /** Unquoted `{`s open: a `,` or `..` in one makes several words. */
    let open = 0
    let but: number | undefined
    const length = (): number => pieces.reduce((n, p) => n + (typeof p === 'object' ? p.text.length : 1), 0)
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
        if (c === '{') open++
        else if (c === '}' && open > 0) open--
        else if (open > 0 && (c === ',' || (c === '.' && this.s[this.i] === '.'))) braces = true
        if (c === '#' || (c === '^' && /(^|\/)$/.test(this.s.slice(start, this.i - 1)))) odd = true
        if (c === '~') but ??= length()
        add(c)
      }
    }
    if (this.s[this.i] === '`') {
      // A word may go on into a backquoted command.
      this.i++
      pieces.push(this.backquoted(false))
      const rest = this.s[this.i] !== undefined && !ENDS.test(this.s[this.i]!) ? this.word() : undefined
      if (rest) {
        pieces.push(...rest.pieces)
        glob ||= rest.glob
        braces ||= !!rest.braces
        odd ||= !!rest.odd || rest.but !== undefined || open > 0
      }
    }
    // Something else that ends a word, like a non-breaking space.
    if (this.i === start) ask()
    const raw = this.s.slice(start, this.i)
    if (glob && (/['"\\]/.test(raw) || raw.includes('***'))) odd = true
    // A class it can't match as the shell does (`[]a]`, `[[:alpha:]]`, `[[=a=]]`): only plain ones.
    if (glob && [...raw.matchAll(/\[/g)].some((m) => !/^\[!?[\w.-]+\]/.test(raw.slice(m.index)))) odd = true
    return { pieces, glob, ...(braces && { braces }), ...(odd && { odd }), ...(but !== undefined && { but }) }
  }

  private quoted(pieces: Piece[], add: (t: string) => void): void {
    for (;;) {
      const c = this.s[this.i++]
      if (c === undefined) ask()
      if (c === '"') return
      // A `\` before a new line takes both out, in quotes too.
      if (c === '\\' && this.s[this.i] === '\n') this.i++
      else if (c === '\\' && /[$`"\\]/.test(this.s[this.i] ?? '')) add(this.s[this.i++]!)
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
      this.started = true
      const { output } = this.list([], ')')
      this.i++
      pieces.push(output === 'here' ? this.here(quoted) : 'unknown')
      return
    }
    const m = /^(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*)|(\?))/.exec(rest)
    if (!m) {
      // A `$` on its own; unquoted, `$"…"` is bash's translated text, which it reads differently.
      if (rest === '' || /^\s/.test(rest) || (quoted && rest.startsWith('"'))) return add('$')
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
      // A name like `-o` or `--output=a.txt` becomes a flag of the program (`sort *` writes).
      if (name.startsWith('-')) return false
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

const exists = (path: string): boolean => {
  try {
    lstatSync(path)
    return true
  } catch {
    return false
  }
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
