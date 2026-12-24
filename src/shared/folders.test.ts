import { describe, expect, it } from 'vitest'
import {
  browsePath,
  earlierFolders,
  folderAbove,
  inHiddenFolder,
  canTick,
  findMentions,
  folderFileKind,
  folderFileTokens,
  folderChangedTo,
  folderName,
  folderTokenLimit,
  isLockfile,
  looksLikePath,
  pastedFolderPath,
  mentionAt,
  mentionFor,
  mayHoldSecrets,
  mentionBefore,
  mentionsWith,
  renameMentions,
  replaceMention,
  shortPath,
  splitMentions,
  ticksWithFolder,
  writtenWithChats,
} from './folders'

describe('folder files', () => {
  it('says what a file would attach as', () => {
    expect(folderFileKind('src/a.ts')).toBe('text')
    expect(folderFileKind('Makefile')).toBe('text')
    expect(folderFileKind('logo.PNG')).toBe('image')
    expect(folderFileKind('docs/spec.pdf')).toBe('pdf')
    expect(folderFileKind('plan.docx')).toBe('document')
    expect(folderFileKind('app.zip')).toBe('binary')
  })

  it('spots files that may hold secrets', () => {
    for (const path of [
      '.env',
      'api/.env.local',
      'id_ed25519',
      'certs/server.pem',
      '.npmrc',
      '.git-credentials',
      'gcp/credentials.json',
    ])
      expect(mayHoldSecrets(path), path).toBe(true)
    for (const path of ['.env.example', 'id_ed25519.pub', 'environment.ts', 'keys.ts'])
      expect(mayHoldSecrets(path), path).toBe(false)
  })

  it('ticks a folder’s files except secrets, lockfiles, links and binaries', () => {
    const file = (path: string) => ({ path, dir: false, size: 10 })
    expect(isLockfile('web/pnpm-lock.yaml')).toBe(true)
    expect(ticksWithFolder(file('src/a.ts'))).toBe(true)
    expect(ticksWithFolder(file('.env'))).toBe(false)
    expect(ticksWithFolder(file('package-lock.json'))).toBe(false)
    expect(canTick(file('package-lock.json'))).toBe(true)
    expect(canTick(file('font.woff2'))).toBe(false)
    expect(canTick({ path: 'up', dir: false, size: 0, link: true })).toBe(false)
  })

  it('estimates a ticked file before reading it, except PDFs and Office files', () => {
    expect(folderFileTokens({ path: 'a.ts', dir: false, size: 400 }, 'app')).toBe(107)
    expect(folderFileTokens({ path: 'a.png', dir: false, size: 400 }, 'app')).toBe(1600)
    expect(folderFileTokens({ path: 'a.pdf', dir: false, size: 400 }, 'app')).toBeNull()
  })

  it('lets ticked files take half the model’s room', () => {
    expect(folderTokenLimit({ limits: { context: 200_000, output: 64_000 } })).toBe(68_000)
    expect(folderTokenLimit({})).toBeNull()
  })
})

describe('findMentions', () => {
  it('finds @paths from home, absolute, relative with a slash, and quoted', () => {
    const text = 'look at @~/dev/app and `@/tmp/x.txt`, @Documents/notes. Also @"~/My Folder" please'
    expect(findMentions(text).map((m) => m.path)).toEqual(['~/dev/app', '/tmp/x.txt', 'Documents/notes', '~/My Folder'])
    const [first] = findMentions(text)
    expect(text.slice(first!.start, first!.end)).toBe('@~/dev/app')
    const quoted = findMentions(text)[3]!
    expect(text.slice(quoted.start, quoted.end)).toBe('@"~/My Folder"')
  })

  it('finds @links too', () => {
    expect(findMentions('read @https://example.com/a?b=1, then answer').map((m) => m.path)).toEqual([
      'https://example.com/a?b=1',
    ])
  })

  it('leaves names and email addresses alone', () => {
    expect(findMentions('ask @liam or mail me@example.com/x')).toEqual([])
  })

  it("finds a bare file name's lines, as the @ menu writes the file and you add the lines", () => {
    expect(findMentions('see @README.md:41-44 and @app.ts:7.').map((m) => m.path)).toEqual([
      'README.md:41-44',
      'app.ts:7',
    ])
    // Not a name, a time or a file without lines.
    expect(findMentions('@liam:30 @README.md @10:30 @README.md:4x')).toEqual([])
  })

  it('writes an attached @path as the name it attached as, keeping the caret in place', () => {
    const text = 'see @~/dev/app and @~/dev/app, then more'
    expect(renameMentions(text, '~/dev/app', 'app', text.length)).toEqual({
      text: 'see @app and @app, then more',
      caret: 'see @app and @app, then more'.length,
    })
    // A caret inside the mention goes after it; one before it stays put.
    expect(renameMentions('see @~/dev/app', '~/dev/app', 'app', 8).caret).toBe(8)
    expect(renameMentions('see @~/dev/app', '~/dev/app', 'app', 2).caret).toBe(2)
    expect(renameMentions('@"~/My Folder" ok', '~/My Folder', 'My Folder').text).toBe('@"My Folder" ok')
    expect(renameMentions('@~/a/b', '~/other', 'b').text).toBe('@~/a/b')
  })

  it('splits out the @names that attached, for the composer to draw as links', () => {
    const names = new Set(['ROADMAP.md', 'My Folder', 'src/app.ts:30-40'])
    expect(splitMentions('look at @ROADMAP.md, then @"My Folder" and @src/app.ts:30-40', names)).toEqual([
      { text: 'look at ' },
      { text: '@ROADMAP.md', mention: 'ROADMAP.md' },
      { text: ', then ' },
      { text: '@"My Folder"', mention: 'My Folder' },
      { text: ' and ' },
      { text: '@src/app.ts:30-40', mention: 'src/app.ts:30-40' },
    ])
    // Only whole mentions: not inside a longer one, an email address or a name that didn't attach.
    expect(splitMentions('@ROADMAP.mdx me@ROADMAP.md @liam', names)).toEqual([
      { text: '@ROADMAP.mdx me@ROADMAP.md @liam' },
    ])
    // A file's mention with lines after it is the lines, not the file.
    expect(splitMentions('@ROADMAP.md:41-44 and @ROADMAP.md: why', names)).toEqual([
      { text: '@ROADMAP.md:41-44 and ' },
      { text: '@ROADMAP.md', mention: 'ROADMAP.md' },
      { text: ': why' },
    ])
    expect(splitMentions('', names)).toEqual([])
    expect(splitMentions('plain', [])).toEqual([{ text: 'plain' }])
  })

  it('splits out a chat the @ menu linked, written as @Its title with its spaces', () => {
    const names = ['Holiday plans', 'My Folder']
    const write = writtenWithChats(new Set(['Holiday plans']))
    expect(splitMentions('see @Holiday plans, and @"My Folder"', names, write)).toEqual([
      { text: 'see ' },
      { text: '@Holiday plans', mention: 'Holiday plans' },
      { text: ', and ' },
      { text: '@"My Folder"', mention: 'My Folder' },
    ])
    // Not once you've changed it, or as part of a longer word.
    expect(splitMentions('@Holiday plan @Holiday plansx', names, write)).toEqual([
      { text: '@Holiday plan @Holiday plansx' },
    ])
  })

  it('finds lines added after a name that attached, bare or quoted', () => {
    const names = ['Makefile', 'My Notes.md', '.eslintrc.json']
    const text = 'see @Makefile:10 and @"My Notes.md":3-5, @.eslintrc.json:2 and @~/a/b.ts:4 but @Makefile'
    expect(mentionsWith(text, names).map((m) => text.slice(m.start, m.end))).toEqual([
      '@Makefile:10',
      '@"My Notes.md":3-5',
      '@.eslintrc.json:2',
      '@~/a/b.ts:4',
    ])
    expect(mentionsWith(text, names).map((m) => m.path)).toEqual([
      'Makefile:10',
      'My Notes.md:3-5',
      '.eslintrc.json:2',
      '~/a/b.ts:4',
    ])
    expect(mentionBefore('see @Makefile:10', 16, names)?.path).toBe('Makefile:10')
    expect(
      renameMentions(
        'see @Makefile:10 ok',
        'Makefile:10',
        'tools/Makefile:10',
        null,
        mentionsWith('see @Makefile:10 ok', names),
      ).text,
    ).toBe('see @tools/Makefile:10 ok')
  })

  it('finds the @path you just finished typing', () => {
    const text = 'see @~/dev/app'
    expect(mentionBefore(text, text.length)?.path).toBe('~/dev/app')
    expect(mentionBefore(text, 3)).toBeNull()
  })
})

describe('shortPath and folderName', () => {
  it('shows your home folder as ~, and a folder by its last name', () => {
    expect(shortPath('/Users/me/dev/x', '/Users/me')).toBe('~/dev/x')
    expect(shortPath('/Users/me', '/Users/me')).toBe('~')
    expect(shortPath('/Users/meg/x', '/Users/me')).toBe('/Users/meg/x')
    expect(folderName('/Users/me/dev/pockagent')).toBe('pockagent')
    expect(folderName('/Users/me/dev/pockagent/')).toBe('pockagent')
    expect(folderName('/')).toBe('/')
  })
})

describe('looksLikePath', () => {
  it('tells a path to go to from words to search for', () => {
    for (const path of ['~', '~/dev', '/opt', '..', '../x', './x', 'apps/item']) expect(looksLikePath(path)).toBe(true)
    for (const words of ['pockagent', 'dev mono', '~x', '.env']) expect(looksLikePath(words)).toBe(false)
  })
})

describe('pastedFolderPath', () => {
  it('takes the quotes, escapes and file:// off a pasted path', () => {
    expect(pastedFolderPath("'/Users/me/My Projects/app'")).toBe('/Users/me/My Projects/app')
    expect(pastedFolderPath('"~/dev/app"')).toBe('~/dev/app')
    expect(pastedFolderPath('/Users/me/My\\ Projects/app\\ \\(old\\)')).toBe('/Users/me/My Projects/app (old)')
    expect(pastedFolderPath('file:///Users/me/My%20Projects/app/')).toBe('/Users/me/My Projects/app/')
    expect(pastedFolderPath('  /Users/me/app\n')).toBe('/Users/me/app')
    expect(pastedFolderPath('~')).toBe('~')
  })
  it('is null for anything but a whole path', () => {
    for (const text of ['pockagent', 'dev/app', '~x', '.env', '', 'file://', 'a\n/b', '/a\n/b'])
      expect(pastedFolderPath(text)).toBeNull()
  })
})

describe('folderChangedTo', () => {
  it('finds where the folder changed, linked, moved or unlinked, but not the first message', () => {
    const messages = ['/a', '/a', '/b', null, null].map((folder) => ({ folder }))
    expect(messages.map((_, i) => folderChangedTo(messages, i))).toEqual([
      null,
      null,
      { folder: '/b' },
      { folder: null },
      null,
    ])
  })
})

describe('mentionAt', () => {
  it('finds the @ being typed at the caret, for the @ menu', () => {
    expect(mentionAt('look at @src/co', 15)).toEqual({ start: 8, query: 'src/co' })
    expect(mentionAt('@', 1)).toEqual({ start: 0, query: '' })
    expect(mentionAt('(@chat', 6)).toEqual({ start: 1, query: 'chat' })
    expect(mentionAt('see @"My Fo', 11)).toEqual({ start: 4, query: 'My Fo' })
    // Only up to the caret.
    expect(mentionAt('@src/core more', 4)).toEqual({ start: 0, query: 'src' })
  })

  it('finds none after a space, inside a word, or in a link', () => {
    expect(mentionAt('@src done', 9)).toBeNull()
    expect(mentionAt('me@example', 10)).toBeNull()
    expect(mentionAt('@https://example.com', 20)).toBeNull()
    expect(mentionAt('no at sign', 5)).toBeNull()
    // Typing the lines after a path (Link code).
    expect(mentionAt('@src/a.ts:', 10)).toBeNull()
    expect(mentionAt('@src/a.ts:30-4', 14)).toBeNull()
  })
})

describe('mentionFor and replaceMention', () => {
  it('writes a path as a mention findMentions reads', () => {
    expect(mentionFor('src/app.ts')).toBe('@src/app.ts')
    expect(mentionFor('README.md')).toBe('@./README.md')
    expect(mentionFor('~/My Notes')).toBe('@"~/My Notes"')
    for (const path of ['src/app.ts', 'README.md', '~/My Notes']) {
      expect(findMentions(mentionFor(path)).length).toBe(1)
    }
  })

  it('replaces the @ being typed, and the rest of its word, putting the caret after', () => {
    expect(replaceMention('see @sr and', 4, 7, '@src/')).toEqual({ text: 'see @src/ and', caret: 9 })
    expect(replaceMention('@srXYZ end', 0, 3, '@src/')).toEqual({ text: '@src/ end', caret: 5 })
  })
})

describe('browsing in Link folder… (Liam’s list)', () => {
  it('splits what’s typed into the folder and what picks among its folders', () => {
    expect(browsePath('~/dev/po')).toEqual({ dir: '~/dev/', filter: 'po' })
    expect(browsePath('~/dev/')).toEqual({ dir: '~/dev/', filter: '' })
    expect(browsePath('/')).toEqual({ dir: '/', filter: '' })
    expect(browsePath('pock')).toEqual({ dir: '', filter: 'pock' })
  })

  it('goes up a folder, from home to the folder it’s in, and no further than the top', () => {
    expect(folderAbove('~/dev/pockagent/', '/Users/me')).toBe('~/dev/')
    expect(folderAbove('~/dev/', '/Users/me')).toBe('~/')
    expect(folderAbove('~/', '/Users/me')).toBe('/Users/')
    expect(folderAbove('/Users/', '/Users/me')).toBe('/')
    expect(folderAbove('/', '/Users/me')).toBe('/')
  })

  it('knows a path in a hidden folder, like a worktree’s', () => {
    expect(inHiddenFolder('/Users/me/.t3/worktrees/pockagent/x')).toBe(true)
    expect(inHiddenFolder('/Users/me/.claude')).toBe(true)
    expect(inHiddenFolder('/Users/me/dev/pockagent')).toBe(false)
    expect(inHiddenFolder('../mangle')).toBe(false)
  })
})

describe('earlierFolders', () => {
  const used = ['/u/dev/a', '/u/dev/b', '/u/notes', '/u/dev/c', '/u/work/d']

  it('lists the used folders Recent leaves out, newest first', () => {
    expect(earlierFolders(used, ['/u/dev/a', '/u/dev/b'], false)).toEqual(['/u/notes', '/u/dev/c', '/u/work/d'])
  })

  it('lists none while something is typed', () => {
    expect(earlierFolders(used, [], true)).toEqual([])
  })

  it('leaves out folders in the one being browsed, which lists them already', () => {
    expect(earlierFolders(used, ['/u/dev/a'], false, '/u/dev')).toEqual(['/u/notes', '/u/work/d'])
    expect(earlierFolders(used, [], false, '/u/dev/')).toEqual(['/u/notes', '/u/work/d'])
  })
})
