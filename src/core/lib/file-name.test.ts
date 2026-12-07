import { describe, expect, it } from 'vitest'
import { attachmentFileName } from './file-name'

describe('attachmentFileName', () => {
  it('keeps a file’s own name, without its folder', () => {
    expect(attachmentFileName('report.pdf', 'application/pdf')).toBe('report.pdf')
    expect(attachmentFileName('app/src/a.ts', 'text/plain')).toBe('a.ts')
  })

  it('gives a page or folder an extension, and drops awkward characters', () => {
    expect(attachmentFileName('How we ship: part 2', 'text/markdown')).toBe('How we ship- part 2.md')
    expect(attachmentFileName('..hidden', 'text/plain')).toBe('hidden.txt')
    expect(attachmentFileName('', 'image/png')).toBe('Attachment')
  })
})
