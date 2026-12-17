import { mkdirSync, mkdtempSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { editableIn, searchLinks } from './work'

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

describe('editableIn (Liam’s list)', () => {
  const base = mkdtempSync(join(tmpdir(), 'pockagent-edits-'))
  const folder = join(base, 'app')
  mkdirSync(join(folder, 'src'), { recursive: true })
  mkdirSync(join(base, 'elsewhere'))
  symlinkSync(join(base, 'elsewhere'), join(folder, 'out'))

  it('takes files in the folder, written already or not, by full path or from it', () => {
    expect(editableIn(folder, join(folder, 'src', 'a.ts'))).toBe(true)
    expect(editableIn(folder, 'src/new/b.ts')).toBe(true)
    expect(editableIn(folder, join(folder, '..notes.md'))).toBe(true)
  })

  it('leaves out files outside it, through .. or a link, and the folder itself', () => {
    expect(editableIn(folder, join(base, 'elsewhere', 'a.ts'))).toBe(false)
    expect(editableIn(folder, join(folder, '..', 'elsewhere', 'a.ts'))).toBe(false)
    expect(editableIn(folder, join(folder, 'out', 'a.ts'))).toBe(false)
    expect(editableIn(folder, folder)).toBe(false)
  })

  it('still asks about the harnesses’ and git’s own settings', () => {
    for (const path of ['.claude/settings.local.json', '.codex/config.toml', '.git/hooks/pre-commit', '.mcp.json']) {
      expect(editableIn(folder, join(folder, path)), path).toBe(false)
    }
    expect(editableIn(folder, join(folder, 'src', '.claude', 'x.md'))).toBe(true)
  })
})
