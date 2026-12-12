import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readCode } from './linked-code'

const tempDir = (): string => mkdtempSync(join(tmpdir(), 'pockagent-test-'))

describe('readCode', () => {
  it('reads a text file’s lines, named by its path in the chat’s folder', async () => {
    const home = tempDir()
    const repo = join(home, 'dev', 'app')
    mkdirSync(join(repo, 'src'), { recursive: true })
    writeFileSync(join(repo, 'src', 'a.ts'), 'one\r\ntwo\nthree\n')
    expect(await readCode('src/a.ts', repo, home)).toEqual({ name: 'src/a.ts', lines: ['one', 'two', 'three'] })
    // Outside the chat's folder, or without one, just its own name.
    expect((await readCode('~/dev/app/src/a.ts', join(home, 'other'), home))?.name).toBe('a.ts')
    expect((await readCode(join(repo, 'src', 'a.ts'), null, home))?.name).toBe('a.ts')
    // A name starting with two dots is still inside.
    writeFileSync(join(repo, '..notes.md'), 'x')
    expect((await readCode('..notes.md', repo, home))?.name).toBe('..notes.md')
  })

  it('finds nothing at a folder or a missing path, and refuses what isn’t text', async () => {
    const home = tempDir()
    writeFileSync(join(home, 'photo.png'), 'x')
    writeFileSync(join(home, 'data.txt'), 'a\u0000b')
    expect(await readCode('.', null, home)).toBeNull()
    expect(await readCode('nope.ts', null, home)).toBeNull()
    await expect(readCode('photo.png', null, home)).rejects.toThrow('Link code works on text files')
    await expect(readCode('data.txt', null, home)).rejects.toThrow('isn’t text')
  })
})
