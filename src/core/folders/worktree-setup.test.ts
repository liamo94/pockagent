import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NO_WORKTREES, type ChatWorktree } from '@shared/types'
import { freePort, insidePath, prepareWorktree, setUpWorktree, worktreeEnv } from './worktree-setup'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A project folder below a repo's top, and a worktree of the repo with the same folder in it. */
function place(): { project: string; tree: ChatWorktree } {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'setup-')))
  made.push(root)
  const repo = join(root, 'repo')
  const top = join(root, 'worktrees', 'repo-abcdef12')
  mkdirSync(join(repo, 'web', 'config'), { recursive: true })
  mkdirSync(join(top, 'web'), { recursive: true })
  writeFileSync(join(repo, 'web', '.env'), 'TOKEN=1')
  writeFileSync(join(repo, 'web', 'config', 'local.json'), '{}')
  return {
    project: join(repo, 'web'),
    tree: { path: join(top, 'web'), top, branch: 'pockagent/abcdef12', repo, port: 4123 },
  }
}

const ok = vi.fn(async () => ({ output: 'done', exitCode: 0, timedOut: false, truncated: false }))

describe('setting up a new worktree (15.1b)', () => {
  it('copies the files the project names into the same place, never over one that’s there', async () => {
    const { project, tree } = place()
    writeFileSync(join(tree.path, '.env.local'), 'mine')
    writeFileSync(join(project, '.env.local'), 'theirs')
    const worktrees = {
      ...NO_WORKTREES,
      own: true,
      copy: ['.env', 'config/', '.env.local', 'gone.txt', '../x', '/etc/hosts'],
    }
    const setup = await setUpWorktree(tree, 'abcdef12-34', { folder: project, worktrees }, ok)
    expect(setup).toEqual({ copied: ['.env', 'config'], missing: ['gone.txt', '../x', '/etc/hosts'] })
    expect(readFileSync(join(tree.path, '.env'), 'utf8')).toBe('TOKEN=1')
    expect(readFileSync(join(tree.path, 'config', 'local.json'), 'utf8')).toBe('{}')
    expect(readFileSync(join(tree.path, '.env.local'), 'utf8')).toBe('mine')
    expect(ok).not.toHaveBeenCalled()
  })

  it('runs its command in the project’s folder in the worktree, with its port and chat', async () => {
    const { project, tree } = place()
    const run = vi.fn(async () => ({
      output: 'x'.repeat(5000) + 'ERR',
      exitCode: 1,
      timedOut: false,
      truncated: false,
    }))
    const worktrees = { ...NO_WORKTREES, own: true, setup: ' pnpm install ' }
    const setup = await setUpWorktree(tree, 'abcdef12-34', { folder: project, worktrees }, run)
    expect(run).toHaveBeenCalledWith('pnpm install', tree.path, {
      timeoutMs: 600_000,
      env: { POCKAGENT_CHAT_ID: 'abcdef12', PORT: '4123' },
    })
    expect(setup).toMatchObject({ copied: [], missing: [], command: 'pnpm install', exitCode: 1 })
    expect(setup!.output!.length).toBeLessThan(2_100)
    expect(setup!.output!.endsWith('ERR')).toBe(true)
  })

  it('does nothing for a project that asks for nothing, and still gives the worktree a port', async () => {
    const { project, tree } = place()
    expect(await setUpWorktree(tree, 'abcdef12', { folder: project, worktrees: NO_WORKTREES }, ok)).toBeNull()
    const ready = await prepareWorktree({ ...tree, port: undefined }, 'abcdef12', null, ok)
    expect(ready.port).toBeGreaterThan(0)
    expect(ready.setup).toBeUndefined()
    expect(ready.readyAt).toBeLessThanOrEqual(Date.now())
  })

  it('finds a port nothing is listening on', async () => {
    const port = await freePort()
    const server = createServer()
    await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve))
    server.close()
  })

  it('keeps paths inside the project', () => {
    expect(insidePath(' config/local.json ')).toBe('config/local.json')
    expect(insidePath('a/../b')).toBe('b')
    expect(insidePath('a/../../b')).toBeNull()
    expect(insidePath('.')).toBeNull()
    expect(worktreeEnv('abcdef12-34', {})).toEqual({ POCKAGENT_CHAT_ID: 'abcdef12' })
  })
})
