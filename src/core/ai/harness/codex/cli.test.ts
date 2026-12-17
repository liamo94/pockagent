import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { changeGoes, filesChanged } from './cli'

describe('a file change with edits allowed (Liam’s list)', () => {
  let folder: string
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'pockagent-codex-'))
  })
  afterEach(() => rmSync(folder, { recursive: true, force: true }))

  it('counts where a rename moves a file to', () => {
    const changes = [
      { path: join(folder, 'a.ts'), kind: { type: 'add' } },
      { path: join(folder, 'notes.sh'), kind: { type: 'update', move_path: join(folder, 'tools', 'notes.sh') } },
      { path: join(folder, 'b.ts'), kind: { type: 'update', move_path: null } },
    ]
    expect(filesChanged({ changes })).toEqual([
      join(folder, 'a.ts'),
      join(folder, 'notes.sh'),
      join(folder, 'tools', 'notes.sh'),
      join(folder, 'b.ts'),
    ])
  })

  it('goes only when every file it touches is one the folder lets go', () => {
    expect(changeGoes([join(folder, 'a.ts'), join(folder, 'tools', 'notes.sh')], folder)).toBe(true)
    expect(changeGoes([join(folder, 'notes.sh'), join(folder, '.git', 'hooks', 'pre-commit')], folder)).toBe(false)
    expect(changeGoes([join(folder, 'notes.sh'), join(tmpdir(), 'elsewhere.sh')], folder)).toBe(false)
    expect(changeGoes([], folder)).toBe(false)
  })
})
