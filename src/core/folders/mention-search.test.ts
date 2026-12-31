import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { mentionSearch } from './mention-search'

const tempDir = (): string => mkdtempSync(join(tmpdir(), 'pockagent-test-'))

/** A home folder with a repo in it: `~/dev/app`. */
function home(): { home: string; repo: string } {
  const home = tempDir()
  const repo = join(home, 'dev', 'app')
  const files = {
    '.gitignore': 'dist\n',
    '.env': 'SECRET=1',
    'README.md': '',
    'src/core/chats/chat-service.ts': '',
    'src/core/chats/titler.ts': '',
    'src/ui/App.tsx': '',
    'dist/bundle.js': '',
  }
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(repo, path, '..'), { recursive: true })
    writeFileSync(join(repo, path), text)
  }
  mkdirSync(join(home, 'Documents'))
  writeFileSync(join(home, 'notes.txt'), '')
  return { home, repo }
}

const paths = (items: { path: string }[]): string[] => items.map((i) => i.path)

describe('mentionSearch', () => {
  it('searches every file in the chat’s folder fuzzily, leaving out what .gitignore does', async () => {
    const { home: h, repo } = home()
    const search = mentionSearch({ home: h, recent: async () => [] })
    expect(paths(await search('chatserv', repo))[0]).toBe('src/core/chats/chat-service.ts')
    expect(paths(await search('titler', repo))).toEqual(['src/core/chats/titler.ts'])
    expect(await search('bundle', repo)).toEqual([])
    expect((await search('app', repo))[0]).toMatchObject({ path: 'src/ui/App.tsx', name: 'App.tsx', where: 'src/ui' })
  })

  it('lists the folder’s top level before you type, folders first', async () => {
    const { home: h, repo } = home()
    const search = mentionSearch({ home: h, recent: async () => [] })
    expect(paths(await search('', repo))).toEqual(['src', '.env', '.gitignore', 'README.md'])
  })

  it('steps through folders once you type a path, from the chat’s folder, ~ or /', async () => {
    const { home: h, repo } = home()
    const search = mentionSearch({ home: h, recent: async () => [] })
    expect(paths(await search('src/', repo))).toEqual(['src/core', 'src/ui'])
    expect((await search('src/', repo))[0]).toMatchObject({ name: 'core', where: 'src' })
    expect((await search('~/', repo))[0]).toMatchObject({ where: '~' })
    expect((await search('/', repo))[0]?.where).toBe('/')
    expect(paths(await search('src/core/chats/ti', repo))).toEqual(['src/core/chats/titler.ts'])
    expect(paths(await search('../', repo))).toEqual(['../app'])
    expect(paths(await search('~/', repo))).toEqual(['~/dev', '~/Documents', '~/notes.txt'])
    expect(paths(await search('~', null))).toEqual(['~/dev', '~/Documents', '~/notes.txt'])
    expect(paths(await search(`${repo}/R`, null))).toEqual([`${repo}/README.md`])
    // Everything in the folder, as Tab lists it, ignored or not; hidden ones once you type a dot.
    expect(paths(await search('./', repo))).toEqual(['./dist', './src', './README.md'])
    expect(paths(await search('./.e', repo))).toEqual(['./.env'])
    expect(await search('nowhere/', repo)).toEqual([])
  })

  it('searches recent folders and your home folder without a chat folder', async () => {
    const { home: h, repo } = home()
    const search = mentionSearch({ home: h, recent: async () => [repo] })
    expect(paths(await search('', null))).toEqual(['~/dev/app', '~/dev', '~/Documents', '~/notes.txt'])
    expect((await search('app', null))[0]).toMatchObject({ path: '~/dev/app', dir: true, where: '~/dev' })
    expect(paths(await search('notes', null))).toEqual(['~/notes.txt'])
  })

  it('lists other folders you’ve used as projects in the composer’s menu, below the files', async () => {
    const { home: h, repo } = home()
    const other = join(h, 'dev', 'pockagent')
    const site = join(h, 'dev', 'liamo.co')
    const inside = join(repo, 'src')
    const search = mentionSearch({ home: h, recent: async () => [repo, other, inside, site] })
    const menu = { chatId: null }
    expect((await search('pock', repo, menu)).at(-1)).toMatchObject({
      path: '~/dev/pockagent',
      name: 'pockagent',
      dir: true,
      where: '~/dev',
      project: true,
    })
    // At the start of a word in the name, not letters picked out of it or a word inside one.
    expect(paths(await search('co', repo, menu)).filter((p) => p.startsWith('~'))).toEqual(['~/dev/liamo.co'])
    expect((await search('agent', repo, menu)).some((i) => i.project)).toBe(false)
    expect((await search('p', repo, menu)).some((i) => i.project)).toBe(false)
    // Before you type, after the folder's top level; never the chat's own folder or one inside it.
    expect(paths(await search('', repo, menu))).toEqual([
      'src',
      '.env',
      '.gitignore',
      'README.md',
      '~/dev/pockagent',
      '~/dev/liamo.co',
    ])
    expect((await search('app', repo, menu)).some((i) => i.project)).toBe(false)
    // Typed paths list only paths, and Link code and Find file get files only.
    expect((await search('src/', repo, menu)).some((i) => i.project)).toBe(false)
    expect((await search('pock', repo)).some((i) => i.project)).toBe(false)
    expect(paths(await search('', repo))).toEqual(['src', '.env', '.gitignore', 'README.md'])
  })

  it('doesn’t list the repo of the worktree the chat is in as another project', async () => {
    const { home: h, repo } = home()
    mkdirSync(join(repo, '.git', 'worktrees', 'fix'), { recursive: true })
    const tree = join(h, 'worktrees', 'app-fix')
    mkdirSync(tree, { recursive: true })
    writeFileSync(join(tree, '.git'), `gitdir: ${join(repo, '.git', 'worktrees', 'fix')}\n`)
    const other = join(h, 'dev', 'pockagent')
    const search = mentionSearch({ home: h, recent: async () => [repo, other] })
    const projects = (await search('', tree, { chatId: null })).filter((i) => i.project)
    expect(projects.map((i) => i.path)).toEqual(['~/dev/pockagent'])
  })

  it('lists your other chats last in the composer’s menu, latest first before you type', async () => {
    const { home: h, repo } = home()
    const chats = async () => [
      { id: 'c0', title: 'This one' },
      { id: 'c1', title: 'Titler ideas' },
      { id: 'c2', title: 'Holiday' },
      { id: 'c3', title: 'Groceries' },
      { id: 'c4', title: 'Taxes' },
    ]
    const done = async () => [{ id: 'c5', title: 'Done one', archivedAt: 1 }, ...(await chats())]
    const search = mentionSearch({ home: h, recent: async () => [repo, join(h, 'dev', 'titler')], chats })
    const menu = { chatId: 'c0' }
    const items = await search('titler', repo, menu)
    expect(items.map((i) => i.chat?.id ?? i.path)).toEqual(['src/core/chats/titler.ts', '~/dev/titler', 'c1'])
    expect(items[2]).toMatchObject({ name: 'Titler ideas', where: 'Chat' })
    expect((await search('', repo, menu)).filter((i) => i.chat).map((i) => i.chat!.id)).toEqual(['c1', 'c2', 'c3'])
    expect((await search('', null, menu)).filter((i) => i.chat).map((i) => i.chat!.id)).toEqual(['c1', 'c2', 'c3'])
    // Done chats aren't among the latest, but a word still finds them.
    const withDone = mentionSearch({ home: h, recent: async () => [], chats: done })
    expect((await withDone('', repo, menu)).filter((i) => i.chat).map((i) => i.chat!.id)).toEqual(['c1', 'c2', 'c3'])
    expect((await withDone('done', repo, menu)).some((i) => i.chat?.id === 'c5')).toBe(true)
    // Not for one letter, a path, the chat you're in, or outside the composer.
    expect((await search('t', repo, menu)).some((i) => i.chat)).toBe(false)
    expect((await search('src/', repo, menu)).some((i) => i.chat)).toBe(false)
    expect((await search('this', repo, menu)).some((i) => i.chat)).toBe(false)
    expect((await search('titler', repo)).some((i) => i.chat)).toBe(false)
  })

  it('lists fewer files for a word when projects or chats follow, so they’re in reach', async () => {
    const { home: h, repo } = home()
    for (let i = 0; i < 30; i++) writeFileSync(join(repo, `note-${i}.md`), '')
    const chats = async () => [{ id: 'c1', title: 'Notes' }]
    const search = mentionSearch({ home: h, recent: async () => [], chats })
    expect(await search('note', repo)).toHaveLength(30)
    const items = await search('note', repo, { chatId: null })
    expect(items).toHaveLength(21)
    expect(items.at(-1)?.chat?.id).toBe('c1')
  })

  it('reuses a folder’s listing for a while, then looks again', async () => {
    const { home: h, repo } = home()
    let now = 0
    const search = mentionSearch({ home: h, recent: async () => [], now: () => now })
    expect(paths(await search('titler', repo))).toHaveLength(1)
    rmSync(join(repo, 'src/core/chats/titler.ts'))
    expect(paths(await search('titler', repo))).toHaveLength(1)
    now = 60_000
    expect(paths(await search('titler', repo))).toEqual([])
  })
})
