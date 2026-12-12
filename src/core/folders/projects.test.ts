import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Project } from '@shared/types'
import { agentProject, readAgentFiles } from './projects'

const scratch = (): string => mkdtempSync(join(tmpdir(), 'projects-'))

describe('projects on disk', () => {
  it('reads CLAUDE.md and AGENTS.md, a copy once', async () => {
    const folder = scratch()
    expect(await readAgentFiles(folder)).toEqual([])
    writeFileSync(join(folder, 'CLAUDE.md'), 'Run pnpm test.\n')
    writeFileSync(join(folder, 'AGENTS.md'), 'Run pnpm test.')
    expect(await readAgentFiles(folder)).toEqual([{ name: 'CLAUDE.md', text: 'Run pnpm test.' }])
    writeFileSync(join(folder, 'AGENTS.md'), 'Use Codex rules.')
    expect((await readAgentFiles(folder)).map((f) => f.name)).toEqual(['CLAUDE.md', 'AGENTS.md'])
  })

  it('makes a project of a folder an agent works in, unless one covers it', async () => {
    const home = scratch()
    const repo = scratch()
    const notes = scratch()
    const used = scratch()
    writeFileSync(join(repo, 'AGENTS.md'), 'Rules.')
    // Claude Code ran in `used`: its session file says so.
    const sessions = join(home, '.claude', 'projects', 'x')
    mkdirSync(sessions, { recursive: true })
    writeFileSync(join(sessions, 's.jsonl'), `${JSON.stringify({ cwd: used })}\n`)
    expect(await agentProject(repo, [], home)).toEqual({ name: repo.split('/').pop(), folder: repo })
    expect(await agentProject(used, [], home)).toMatchObject({ folder: used })
    expect(await agentProject(notes, [], home)).toBeNull()
    const inside = { folder: repo } as Project
    expect(await agentProject(repo, [inside], home)).toBeNull()
  })

  it('never makes your home folder a project, or one it is in', async () => {
    const home = scratch()
    writeFileSync(join(home, 'CLAUDE.md'), 'Everywhere.')
    const sessions = join(home, '.claude', 'projects', 'home')
    mkdirSync(sessions, { recursive: true })
    writeFileSync(join(sessions, 's.jsonl'), `${JSON.stringify({ cwd: home })}\n`)
    expect(await agentProject(home, [], home)).toBeNull()
    expect(await agentProject(join(home, '..'), [], home)).toBeNull()
  })
})
