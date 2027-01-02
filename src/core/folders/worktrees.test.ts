import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Chat, ChatWorktree } from '@shared/types'
import { chatFilesFolder, Worktrees } from './worktrees'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function repo(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'worktrees-repo-')))
  made.push(dir)
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir })
  git('init', '-q')
  git('config', 'user.email', 'test@example.com')
  git('config', 'user.name', 'Test')
  mkdirSync(join(dir, 'app'))
  writeFileSync(join(dir, 'app', 'a.txt'), 'one')
  git('add', '.')
  git('commit', '-qm', 'First')
  return dir
}

function store(taken?: (dir: string) => string[]): Worktrees {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'worktrees-store-')))
  made.push(dir)
  return new Worktrees(join(dir, 'worktrees'), async () => taken?.(join(dir, 'worktrees')) ?? [])
}

describe('a chat’s own worktree', () => {
  it('checks out the repo on a branch of its own, in the same folder inside it', async () => {
    const root = repo()
    const worktrees = store()
    const tree = await worktrees.create(join(root, 'app'), 'abcdef12-3456')
    expect(tree.branch).toBe('pockagent/abcdef12')
    expect(tree.repo).toBe(root)
    expect(tree.path).toBe(join(tree.top, 'app'))
    expect(readFileSync(join(tree.path, 'a.txt'), 'utf8')).toBe('one')
    // A change there isn't in the folder.
    writeFileSync(join(tree.path, 'a.txt'), 'two')
    expect(readFileSync(join(root, 'app', 'a.txt'), 'utf8')).toBe('one')
    expect(execFileSync('git', ['branch', '--list', 'pockagent/*'], { cwd: root, encoding: 'utf8' })).toContain(
      'pockagent/abcdef12',
    )
  })

  it('names one apart from another chat’s with its name, which started over from it (/clear)', async () => {
    const root = repo()
    const tops: string[] = []
    const worktrees = store(() => tops)
    const handed = await worktrees.create(root, 'abcdef12-3456')
    tops.push(handed.top)
    // The new chat has it now: the chat it was named for makes one of its own beside it.
    const again = await worktrees.create(root, 'abcdef12-3456')
    expect(again.branch).toBe('pockagent/abcdef12-2')
    expect(again.top).toBe(`${handed.top}-2`)
    expect(existsSync(handed.top)).toBe(true)
  })

  it('won’t remove one with changes unless forced, and keeps its branch', async () => {
    const root = repo()
    const worktrees = store()
    const tree = await worktrees.create(root, 'abcdef12-3456')
    writeFileSync(join(tree.path, 'app', 'a.txt'), 'two')
    await expect(worktrees.remove(tree)).rejects.toThrow('1 changed file not committed')
    await worktrees.remove(tree, true)
    expect(existsSync(tree.top)).toBe(false)
    expect(execFileSync('git', ['branch', '--list', 'pockagent/*'], { cwd: root, encoding: 'utf8' })).toContain(
      'pockagent/abcdef12',
    )
  })

  it('gives a chat its branch back when it has one again, with what it committed there', async () => {
    const root = repo()
    const worktrees = store()
    const first = await worktrees.create(root, 'abcdef12-3456')
    writeFileSync(join(first.path, 'app', 'a.txt'), 'two')
    execFileSync('git', ['commit', '-qam', 'Second'], { cwd: first.path })
    await worktrees.remove(first)
    const again = await worktrees.create(root, 'abcdef12-3456')
    expect(again.branch).toBe('pockagent/abcdef12')
    expect(readFileSync(join(again.path, 'app', 'a.txt'), 'utf8')).toBe('two')
  })

  it('forks one: a branch of its own from the chat’s, with its changes not committed yet', async () => {
    const root = repo()
    const worktrees = store()
    const tree = await worktrees.create(join(root, 'app'), 'abcdef12-3456')
    writeFileSync(join(tree.path, 'a.txt'), 'two')
    writeFileSync(join(tree.path, 'new.txt'), 'new')
    const fork = await worktrees.fork(tree, '98765432-1000')
    expect(fork).toMatchObject({ branch: 'pockagent/98765432', repo: root, path: join(fork.top, 'app') })
    expect(readFileSync(join(fork.path, 'a.txt'), 'utf8')).toBe('two')
    expect(readFileSync(join(fork.path, 'new.txt'), 'utf8')).toBe('new')
    // The original's own index is as it was, and a change in one isn't in the other.
    expect(execFileSync('git', ['status', '--porcelain'], { cwd: tree.top, encoding: 'utf8' })).toBe(
      ' M app/a.txt\n?? app/new.txt\n',
    )
    writeFileSync(join(fork.path, 'a.txt'), 'three')
    expect(readFileSync(join(tree.path, 'a.txt'), 'utf8')).toBe('two')
  })

  it('forks the folder itself: a branch from its commit, with the folder’s changes', async () => {
    const root = repo()
    writeFileSync(join(root, 'app', 'a.txt'), 'two')
    writeFileSync(join(root, 'app', 'new.txt'), 'new')
    const fork = await store().forkFolder(join(root, 'app'), '13572468-0000')
    expect(fork).toMatchObject({ branch: 'pockagent/13572468', repo: root, path: join(fork.top, 'app') })
    expect(readFileSync(join(fork.path, 'a.txt'), 'utf8')).toBe('two')
    expect(readFileSync(join(fork.path, 'new.txt'), 'utf8')).toBe('new')
    writeFileSync(join(fork.path, 'a.txt'), 'three')
    expect(readFileSync(join(root, 'app', 'a.txt'), 'utf8')).toBe('two')
  })

  it('says a folder outside git can’t have one', () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'worktrees-plain-')))
    made.push(dir)
    expect(store().canHave(dir)).toBe(false)
  })

  it('says a repo with no commit yet can’t have one, as a worktree starts from a commit', () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'worktrees-empty-')))
    made.push(dir)
    execFileSync('git', ['init', '-q'], { cwd: dir })
    writeFileSync(join(dir, 'a.txt'), 'one')
    expect(store().canHave(dir)).toBe(false)
    expect(store().canHave(repo())).toBe(true)
  })

  it('leaves nothing of a fork whose changes don’t apply: no worktree, no branch', async () => {
    const root = repo()
    const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' })
    git('switch', '-qc', 'other')
    writeFileSync(join(root, 'app', 'a.txt'), 'elsewhere')
    git('commit', '-qam', 'Other')
    git('switch', '-q', '-')
    writeFileSync(join(root, 'app', 'a.txt'), 'two')
    const worktrees = store()
    const from = { path: root, top: root, branch: 'other', repo: root }
    await expect(worktrees.fork(from, '24681357-0000')).rejects.toThrow(/git apply/)
    expect(git('branch', '--list', 'pockagent/*')).toBe('')
    expect(git('worktree', 'list')).not.toContain('24681357')
  })

  it('keeps a yes for a repo, so git runs once per repo', () => {
    const root = repo()
    const worktrees = store()
    expect(worktrees.canHave(root)).toBe(true)
    // Its commits gone would answer no from git; the yes it kept still holds.
    rmSync(join(root, '.git', 'refs', 'heads'), { recursive: true, force: true })
    expect(worktrees.canHave(root)).toBe(true)
  })

  it('brings back a branch gone here from the remote’s copy, so what was pushed isn’t lost', async () => {
    const root = repo()
    const remote = realpathSync(mkdtempSync(join(tmpdir(), 'worktrees-remote-')))
    made.push(remote)
    const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
    execFileSync('git', ['init', '-q', '--bare'], { cwd: remote })
    git('remote', 'add', 'origin', remote)
    git('push', '-q', 'origin', 'HEAD:main')
    const worktrees = store()
    const tree = await worktrees.create(root, 'abcdef12-3456')
    writeFileSync(join(tree.path, 'app', 'a.txt'), 'pushed')
    execFileSync('git', ['commit', '-qam', 'Pushed'], { cwd: tree.top })
    execFileSync('git', ['push', '-q', 'origin', tree.branch], { cwd: tree.top })
    await worktrees.remove(tree, true)
    git('branch', '-D', tree.branch)
    const back = await worktrees.restore(tree)
    expect(readFileSync(join(back.path, 'app', 'a.txt'), 'utf8')).toBe('pushed')
    // One merged away starts from the default branch, as before.
    await worktrees.remove(back, true)
    git('branch', '-D', tree.branch)
    const fresh = await worktrees.restore({ ...tree, branchDeleted: true })
    expect(readFileSync(join(fresh.path, 'app', 'a.txt'), 'utf8')).toBe('one')
  })

  it('removes a copy’s branch with it when asked', async () => {
    const root = repo()
    const worktrees = store()
    const fork = await worktrees.forkFolder(root, '11112222-0000')
    await worktrees.remove(fork, true, true)
    expect(existsSync(fork.top)).toBe(false)
    expect(execFileSync('git', ['branch', '--list', 'pockagent/*'], { cwd: root, encoding: 'utf8' })).toBe('')
  })

  describe('when the chat’s project changes', () => {
    it('keeps the worktree for a folder in the same repo, working in that folder inside it', async () => {
      const root = repo()
      mkdirSync(join(root, 'site'))
      const worktrees = store()
      const tree = await worktrees.create(join(root, 'app'), 'abcdef12-3456')
      expect(await worktrees.moveTo(tree, join(root, 'site'))).toEqual({ ...tree, path: join(tree.top, 'site') })
      expect(await worktrees.moveTo(tree, root)).toEqual({ ...tree, path: tree.top })
      expect(existsSync(tree.top)).toBe(true)
    })

    it('removes it for another repo, keeping its branch, and the chat gets a new one there', async () => {
      const root = repo()
      const other = repo()
      const worktrees = store()
      const tree = await worktrees.create(root, 'abcdef12-3456')
      expect(await worktrees.moveTo(tree, other)).toBe('new')
      expect(existsSync(tree.top)).toBe(false)
      expect(execFileSync('git', ['branch', '--list', 'pockagent/*'], { cwd: root, encoding: 'utf8' })).toContain(
        'pockagent/abcdef12',
      )
    })

    it('has none for a folder outside git, or no project', async () => {
      const plain = realpathSync(mkdtempSync(join(tmpdir(), 'worktrees-plain-')))
      made.push(plain)
      const worktrees = store()
      expect(await worktrees.moveTo('new', plain)).toBeNull()
      expect(await worktrees.moveTo('new', null)).toBeNull()
      expect(await worktrees.moveTo('new', repo())).toBe('new')
      expect(await worktrees.moveTo(null, repo())).toBeNull()
      const tree = await worktrees.create(repo(), 'abcdef12-3456')
      expect(await worktrees.moveTo(tree, null)).toBeNull()
      expect(existsSync(tree.top)).toBe(false)
    })

    it('lets go of one deleted outside pockagent, rather than failing', async () => {
      const root = repo()
      const worktrees = store()
      const tree = await worktrees.create(root, 'abcdef12-3456')
      rmSync(tree.top, { recursive: true, force: true })
      expect(await worktrees.moveTo(tree, repo())).toBe('new')
      expect(execFileSync('git', ['worktree', 'list'], { cwd: root, encoding: 'utf8' })).not.toContain(tree.top)
      expect(execFileSync('git', ['branch', '--list', 'pockagent/*'], { cwd: root, encoding: 'utf8' })).toContain(
        'pockagent/abcdef12',
      )
    })

    it('refuses while its worktree has changes not committed, and leaves it as it was', async () => {
      const root = repo()
      const worktrees = store()
      const tree = await worktrees.create(root, 'abcdef12-3456')
      writeFileSync(join(tree.path, 'app', 'a.txt'), 'two')
      await expect(worktrees.moveTo(tree, repo())).rejects.toThrow(
        'Its worktree has 1 changed file not committed. Commit them, or turn off Its own worktree, before changing the project.',
      )
      expect(readFileSync(join(tree.path, 'app', 'a.txt'), 'utf8')).toBe('two')
    })
  })

  it('hands over the changes not committed, new files too, without touching what’s staged', async () => {
    const root = repo()
    const worktrees = store()
    writeFileSync(join(root, 'app', 'a.txt'), 'two')
    writeFileSync(join(root, 'app', 'new.txt'), 'fresh')
    // Outside the folder: another project in the same repo, or a secret nobody ignored.
    writeFileSync(join(root, '.env'), 'TOKEN=secret')
    const diff = await worktrees.changes(join(root, 'app'))
    expect(diff).toContain('-one')
    expect(diff).toContain('+two')
    expect(diff).toContain('+++ b/app/new.txt')
    expect(diff).not.toContain('TOKEN')
    expect(execFileSync('git', ['diff', '--cached', '--name-only'], { cwd: root, encoding: 'utf8' })).toBe('')
    expect(await worktrees.changes(tmpdir())).toBeNull()
  })
})

describe('making a chat’s worktree when it’s first needed (15.1)', () => {
  const chat = (folder: string, patch: Partial<Chat> = {}): Chat =>
    ({
      id: 'abcdef12-3456',
      folder,
      worktree: 'new',
      worksInFolder: true,
      model: { providerId: 'claude-code', modelId: 'sonnet' },
      ...patch,
    }) as Chat

  it('makes it once when a reply and a `!` ask at the same time', async () => {
    const root = repo()
    const worktrees = store()
    const saved: ChatWorktree[] = []
    const save = async (made: ChatWorktree): Promise<void> => void saved.push(made)
    const [a, b] = await Promise.all([worktrees.ensure(chat(root), save), worktrees.ensure(chat(root), save)])
    expect(a).toEqual(b)
    expect(saved).toHaveLength(1)
    expect(existsSync(join(a!.top, 'app', 'a.txt'))).toBe(true)
  })

  it('puts a harness chat’s files in its worktree, and leaves a chat model’s in the folder', async () => {
    const root = repo()
    const worktrees = store()
    const save = async (): Promise<void> => {}
    const files = await chatFilesFolder(chat(join(root, 'app')), worktrees, save)
    expect(files).toMatch(/worktrees\/worktrees-repo-.*-abcdef12\/app$/)
    const keyed = chat(join(root, 'app'), { id: 'bbbbbbbb-1', model: { providerId: 'anthropic', modelId: 'claude' } })
    expect(await chatFilesFolder(keyed, worktrees, save)).toBe(join(root, 'app'))
    expect(await chatFilesFolder(chat(root, { id: 'cccccccc-1', worktree: null }), worktrees, save)).toBe(root)
  })

  it('says how to work in the folder when the worktree can’t be made', async () => {
    const worktrees = store()
    await expect(chatFilesFolder(chat(tmpdir()), worktrees, async () => {})).rejects.toThrow(
      /Turn off Its own worktree/,
    )
  })
})

describe('a worker’s copy (hand_off)', () => {
  const branches = (root: string): string =>
    execFileSync('git', ['branch', '--list', 'pockagent/*'], { cwd: root, encoding: 'utf8' })
  const log = (top: string): string[] =>
    execFileSync('git', ['log', '--format=%s'], { cwd: top, encoding: 'utf8' }).trim().split('\n')

  it('starts from the folder’s changes, committed apart, and goes, branch and all, if it changed nothing', async () => {
    const root = repo()
    writeFileSync(join(root, 'app', 'a.txt'), 'parent’s edit')
    writeFileSync(join(root, 'app', 'new.txt'), 'new file')
    const worktrees = store()
    const { tree, base } = await worktrees.copyForWorker(join(root, 'app'), 'abcdef12-3456')
    expect(readFileSync(join(tree.path, 'a.txt'), 'utf8')).toBe('parent’s edit')
    expect(readFileSync(join(tree.path, 'new.txt'), 'utf8')).toBe('new file')
    expect(log(tree.top)[0]).toBe('pockagent: changes not committed yet when the worker started')
    // The folder itself is as it was.
    expect(execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' })).toContain('a.txt')
    expect(await worktrees.settleCopy(tree, base, 'Worker: look')).toEqual({ removed: true })
    expect(existsSync(tree.top)).toBe(false)
    expect(branches(root)).toBe('')
  })

  it('keeps one it changed, with what it left committed on its branch', async () => {
    const root = repo()
    const worktrees = store()
    const { tree, base } = await worktrees.copyForWorker(root, 'abcdef12-3456')
    writeFileSync(join(tree.path, 'app', 'a.txt'), 'fixed')
    const settled = await worktrees.settleCopy(tree, base, 'Worker: fix it')
    expect(settled).toMatchObject({ commits: 1, committedLeft: true })
    expect('stat' in settled && settled.stat).toContain('app/a.txt')
    expect(log(tree.top)[0]).toBe('Worker: fix it')
    expect(branches(root)).toContain('pockagent/abcdef12')
    // The folder has none of it.
    expect(readFileSync(join(root, 'app', 'a.txt'), 'utf8')).toBe('one')
  })
})
