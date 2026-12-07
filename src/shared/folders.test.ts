import { describe, expect, it } from 'vitest'
import {
  canTick,
  findMentions,
  folderFileKind,
  folderFileTokens,
  folderTokenLimit,
  isLockfile,
  mayHoldSecrets,
  mentionBefore,
  renameMentions,
  ticksWithFolder,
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
    for (const path of ['.env', 'api/.env.local', 'id_ed25519', 'certs/server.pem', '.npmrc'])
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

  it('finds the @path you just finished typing', () => {
    const text = 'see @~/dev/app'
    expect(mentionBefore(text, text.length)?.path).toBe('~/dev/app')
    expect(mentionBefore(text, 3)).toBeNull()
  })
})
