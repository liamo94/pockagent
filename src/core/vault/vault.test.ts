import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Message } from '@shared/types'
import { readNote, saveToVault, searchVault, vaultFile, vaultNote } from './vault'

const message = (role: Message['role'], text: string, extra: Partial<Message> = {}): Message =>
  ({ role, parts: [{ type: 'text', text }], attachments: [], model: null, ...extra }) as Message
const opus = { providerId: 'anthropic', modelId: 'claude-opus' } as const
const chat = { id: 'c1', title: 'Tax: "receipts"', tags: ['tax', 'travel plans'], temporary: false }
const at = new Date(2026, 11, 14, 9, 5)
const folder = (): string => mkdtempSync(join(tmpdir(), 'vault-test-'))

describe('the vault (11.11)', () => {
  it('writes front matter Obsidian reads as properties, then the export', () => {
    const note = vaultNote(
      chat,
      [message('user', 'Which?'), message('assistant', 'This one.', { model: opus })],
      () => 'Opus',
      at,
    )
    expect(note).toBe(
      [
        '---',
        'title: "Tax: \\"receipts\\""',
        'models: ["Opus"]',
        'saved: 2026-12-14T09:05',
        'chat: "pockagent://chat/c1"',
        'tags: ["tax","travel-plans"]',
        'source: pockagent',
        '---',
        '',
        '# Tax: "receipts"',
        '',
        '## You',
        '',
        'Which?',
        '',
        '## Opus',
        '',
        'This one.',
        '',
      ].join('\n'),
    )
    // A temporary chat is gone once you leave it: no link back.
    expect(vaultNote({ ...chat, temporary: true }, [], () => '', at)).not.toContain('chat:')
    expect(readNote(note).fields).toMatchObject({
      title: 'Tax: "receipts"',
      saved: '2026-12-14T09:05',
      source: 'pockagent',
    })
  })

  it('saves a new file each time, never over one, and says when the folder is gone', async () => {
    const vault = folder()
    expect(await saveToVault(vault, 'Tax/2026', 'one', at)).toBe('Tax 2026 2026-12-14.md')
    expect(await saveToVault(vault, 'Tax/2026', 'two', at)).toBe('Tax 2026 2026-12-14 2.md')
    expect(readFileSync(join(vault, 'Tax 2026 2026-12-14.md'), 'utf8')).toBe('one')
    await expect(saveToVault(join(vault, 'gone'), 'x', 'x', at)).rejects.toThrow('Settings → Vault')
  })

  it('finds what pockagent saved by title and text, newest first, leaving other notes out', async () => {
    const vault = folder()
    const save = (title: string, text: string, when: Date) =>
      saveToVault(
        vault,
        title,
        vaultNote({ ...chat, title }, [message('assistant', text, { model: opus })], () => 'Opus', when),
        when,
      )
    await save('Receipts', 'Keep the hotel bill.', new Date(2026, 11, 1))
    await save('Flights', 'Book the hotel early.', new Date(2026, 11, 10))
    writeFileSync(join(vault, 'My own note.md'), '# Hotel thoughts\n')

    const found = await searchVault(vault, 'hotel')
    expect(found.map((n) => [n.title, n.snippet, n.chatId])).toEqual([
      ['Flights', 'Book the hotel early.', 'c1'],
      ['Receipts', 'Keep the hotel bill.', 'c1'],
    ])
    expect((await searchVault(vault, 'hotel bill')).map((n) => n.title)).toEqual(['Receipts'])
    expect(await searchVault(join(vault, 'gone'), '')).toEqual([])
  })

  it('only opens files inside the vault', () => {
    expect(vaultFile('/v', 'Tax.md')).toBe('/v/Tax.md')
    expect(() => vaultFile('/v', '../secrets.md')).toThrow()
    expect(() => vaultFile('/v', 'Tax.sh')).toThrow()
  })
})
