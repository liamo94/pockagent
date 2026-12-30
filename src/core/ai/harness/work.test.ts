import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defaultMode, editableIn, editsOnlyAllows, searchLinks, sessionGone, worktreeNote } from './work'
import type { Tool } from '../tools/tool'

describe('sessionGone (a session the harness deleted)', () => {
  it('knows Claude Code’s and Codex’s words, in the error or its causes', () => {
    expect(sessionGone(new Error('No conversation found with session ID: 0b8f1c2e-1111-2222-3333-444455556666'))).toBe(
      true,
    )
    expect(sessionGone(new Error('no rollout found for thread id 019a-…'))).toBe(true)
    expect(
      sessionGone(new Error('Stream failed', { cause: new Error('No conversation found with session ID: x') })),
    ).toBe(true)
    expect(sessionGone('No conversation found with session ID: x')).toBe(true)
  })

  it('is false for other failures', () => {
    expect(sessionGone(new Error('Prompt is too long'))).toBe(false)
    expect(sessionGone(new Error('Claude Code couldn’t answer.'))).toBe(false)
    expect(sessionGone(null)).toBe(false)
  })
})

describe('defaultMode (the mode button’s Default)', () => {
  it('is Settings’ row for the harness, and left to Claude Code, what its settings say', async () => {
    const yes = () => Promise.resolve(true)
    expect(await defaultMode('allow', null)).toBe('edits')
    expect(await defaultMode('full', yes)).toBe('full')
    expect(await defaultMode('ask', yes)).toBe('ask')
    expect(await defaultMode('claude-code', yes)).toBe('edits')
    expect(await defaultMode('claude-code', () => Promise.resolve(false))).toBe('ask')
    expect(await defaultMode('claude-code', () => Promise.reject(new Error('no')))).toBe('ask')
    expect(await defaultMode('claude-code', null)).toBe('ask')
  })
})

describe('searchLinks (12.22)', () => {
  it('reads the pages Claude Code’s WebSearch found', () => {
    const result =
      'Web search results for query: "lisbon weather"\n\nLinks: [{"title":"Lisbon forecast","url":"https://example.com/lisbon"},{"title":"","url":"https://example.org/pt"}]\n\nIt’s sunny.'
    expect(searchLinks(result)).toEqual([
      { url: 'https://example.com/lisbon', title: 'Lisbon forecast' },
      { url: 'https://example.org/pt' },
    ])
  })

  it('falls back to any links in it', () => {
    expect(searchLinks('See https://example.com/a and (https://example.com/b).')).toEqual([
      { url: 'https://example.com/a' },
      { url: 'https://example.com/b' },
    ])
  })
})

describe('editsOnlyAllows (15.9)', () => {
  it('matches a file however its folder is reached, through a link or not, and nothing else', () => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), 'pockagent-only-')))
    try {
      mkdirSync(join(base, 'real', 'src'), { recursive: true })
      symlinkSync(join(base, 'real'), join(base, 'via'))
      // git names the files from the real path; the agent works from the linked one.
      const files = [join(base, 'real', 'src', 'a.ts')]
      expect(editsOnlyAllows(files, join(base, 'via'), 'src/a.ts')).toBe(true)
      expect(editsOnlyAllows(files, '/', join(base, 'via', 'src', 'a.ts'))).toBe(true)
      expect(editsOnlyAllows([join(base, 'via', 'src', 'a.ts')], join(base, 'real'), 'src/a.ts')).toBe(true)
      expect(editsOnlyAllows(files, join(base, 'via'), 'src/b.ts')).toBe(false)
      expect(editsOnlyAllows(files, join(base, 'via'), '../real/src/../.env')).toBe(false)
    } finally {
      rmSync(base, { recursive: true, force: true })
    }
  })
})

describe('editableIn (Liam’s list)', () => {
  let base: string
  let folder: string
  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), 'pockagent-edits-'))
    folder = join(base, 'app')
    mkdirSync(join(folder, 'src'), { recursive: true })
    mkdirSync(join(folder, '.claude'))
    mkdirSync(join(base, 'elsewhere'))
    symlinkSync(join(base, 'elsewhere'), join(folder, 'out'))
  })
  afterEach(() => rmSync(base, { recursive: true, force: true }))
  const editable = (path: string): boolean => editableIn(folder, path, join(base, 'home'))

  it('takes files in the folder, written already or not, by full path or from it', () => {
    expect(editable(join(folder, 'src', 'a.ts'))).toBe(true)
    expect(editable('src/new/b.ts')).toBe(true)
    expect(editable(join(folder, '..notes.md'))).toBe(true)
  })

  it('leaves out files outside it, through .. or a link, and the folder itself', () => {
    expect(editable(join(base, 'elsewhere', 'a.ts'))).toBe(false)
    expect(editable(join(folder, '..', 'elsewhere', 'a.ts'))).toBe(false)
    expect(editable(join(folder, 'out', 'a.ts'))).toBe(false)
    expect(editable(folder)).toBe(false)
  })

  it('still asks about what Claude Code’s acceptEdits does: settings, hooks and scripts, anywhere in it', () => {
    for (const path of [
      '.claude/settings.local.json',
      '.codex/config.toml',
      '.git/hooks/pre-commit',
      '.git',
      '.vscode/tasks.json',
      '.husky/pre-commit',
      'packages/web/.git/config',
      'src/.claude/commands/x.md',
      '.config/git/config',
      '.mcp.json',
      '.zshrc',
      'packages/web/.npmrc',
      'lefthook.yml',
    ]) {
      expect(editable(join(folder, path)), path).toBe(false)
    }
    expect(editable(join(folder, 'src', 'git', 'x.md'))).toBe(true)
  })

  it('ignores case, as the Mac’s disk does', () => {
    expect(editable(join(folder, '.Claude', 'settings.json'))).toBe(false)
    expect(editable(join(folder, '.GIT', 'hooks', 'pre-commit'))).toBe(false)
    expect(editable(join(folder, '.ZSHRC'))).toBe(false)
  })

  it('lets nothing go in your home folder itself, or one above it', () => {
    expect(editableIn(folder, join(folder, 'notes.md'), folder)).toBe(false)
    expect(editableIn(base, join(base, 'notes.md'), folder)).toBe(false)
    expect(editableIn(folder, join(folder, 'notes.md'), base)).toBe(true)
  })
})

describe('what the harness is told about its worktree (15.1b)', () => {
  it('names its port, and what its setup did when that failed', () => {
    const plain = worktreeNote({ worktreeBranch: 'pockagent/abcdef12' })
    expect(plain).not.toContain('port')
    const note = worktreeNote({
      worktreeBranch: 'pockagent/abcdef12',
      worktreePort: 4123,
      worktreeSetup: { copied: ['.env'], missing: [], command: 'pnpm install', exitCode: 1, output: 'ERR_PNPM' },
    })
    expect(note).toContain('own port is 4123 (also in $PORT)')
    expect(note).toContain('copied .env from the user’s folder'.replace('’', "'"))
    expect(note).toContain('ran `pnpm install`, which failed (exit 1)')
    expect(note).toContain('ERR_PNPM')
  })
})

describe('what the harness is told about moving (15.11)', () => {
  it('points at use_worktree when it has it, and warns about a fork’s code', () => {
    expect(worktreeNote({ worktreeBranch: 'pockagent/abcdef12' })).toContain('You cannot leave it yourself.')
    const tool = { name: 'use_worktree' } as Tool
    const moves = worktreeNote({ worktreeBranch: 'feature', tools: [tool] })
    expect(moves).toContain('use use_worktree, which moves this worktree when your reply ends')
    expect(moves).not.toContain('cannot leave')
    const fork = worktreeNote({ worktreeBranch: 'pockagent/abcdef12-pr-7', worktreeForeign: true })
    expect(fork).toContain("comes from someone else's fork")
  })
})

describe('what the harness is told in the folder itself (15.11)', () => {
  it('points at use_worktree rather than checking out in the user’s folder', () => {
    expect(worktreeNote({})).toBe('')
    const note = worktreeNote({ tools: [{ name: 'use_worktree' } as Tool] })
    expect(note).toContain('use use_worktree')
    expect(note).toContain('never run git switch, git checkout or gh pr checkout here')
  })
})
