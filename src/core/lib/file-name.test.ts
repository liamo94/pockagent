import { describe, expect, it } from 'vitest'
import { attachmentFileName } from './file-name'

describe('attachmentFileName', () => {
  it('keeps a file’s own name, without its folder', () => {
    expect(attachmentFileName('report.pdf', 'application/pdf')).toBe('report.pdf')
    expect(attachmentFileName('app/src/a.ts', 'text/plain')).toBe('a.ts')
    expect(attachmentFileName('deploy.sh', 'text/plain', 'text')).toBe('deploy.sh')
  })

  it('gives a page or folder an extension, and drops awkward characters', () => {
    expect(attachmentFileName('How we ship: part 2', 'text/markdown')).toBe('How we ship- part 2.md')
    expect(attachmentFileName('..hidden', 'text/plain')).toBe('hidden.txt')
    expect(attachmentFileName('', 'image/png')).toBe('Attachment')
  })

  it('always writes a page as Markdown, whatever its title ends in', () => {
    expect(attachmentFileName('Release notes v2.1', 'text/markdown', 'page')).toBe('Release notes v2.1.md')
    expect(attachmentFileName('x.command', 'text/markdown', 'page')).toBe('x.command.md')
    expect(attachmentFileName('README.md', 'text/markdown', 'page')).toBe('README.md')
  })

  it('never writes a name macOS would run, install or follow when opened', () => {
    expect(attachmentFileName('run.command', 'text/plain', 'text')).toBe('run.command.txt')
    expect(attachmentFileName('Setup.PKG', 'application/octet-stream')).toBe('Setup.PKG.txt')
    expect(attachmentFileName('site.webloc', 'text/plain')).toBe('site.webloc.txt')
    expect(attachmentFileName('a.terminal', 'text/plain')).toBe('a.terminal.txt')
    expect(attachmentFileName('run.command. ', 'text/plain')).toBe('run.command.txt')
    // Right-to-left override, so it would show as "notes‮fdp.command" → "notesdnammoc.pdf".
    expect(attachmentFileName('notes‮fdp.command', 'text/plain')).toBe('notesfdp.command.txt')
  })
})
