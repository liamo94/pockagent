import { describe, expect, it } from 'vitest'
import { fileIcon } from './file-icons'

const look = (path: string): string => {
  const icon = fileIcon(path)
  return `${'symbol' in icon ? icon.symbol : icon.Icon.displayName} ${icon.hue}`
}

describe('fileIcon', () => {
  it("takes Pierre's icon and colour for code and config", () => {
    expect(look('docs/ROADMAP.md')).toBe('file-tree-builtin-markdown green')
    expect(look('scripts/make-icons.py')).toBe('file-tree-builtin-python blue')
    expect(look('src/App.tsx')).toBe('file-tree-builtin-react cyan')
    expect(look('src/styles.css')).toBe('file-tree-builtin-css indigo')
    expect(look('resources/mascot.png')).toBe('file-tree-builtin-image pink')
    expect(look('package.json')).toBe('file-tree-builtin-npm red')
    expect(look('src/a.test.ts')).toBe('file-tree-builtin-typescript-test red')
  })

  it('names the file by its last part, whatever its case', () => {
    expect(look('~/Downloads/README.MD')).toBe('file-tree-builtin-markdown green')
    expect(look('/Users/liam/Dockerfile')).toBe('file-tree-builtin-docker blue')
  })

  it('gives documents, video and audio a Lucide icon', () => {
    expect(look('Report.pdf')).toBe('FileType red')
    expect(look('notes.docx')).toBe('FileText blue')
    expect(look('budget.xlsx')).toBe('FileSpreadsheet green')
    expect(look('talk.key')).toBe('Presentation orange')
    expect(look('clip.mov')).toBe('Film purple')
    expect(look('memo.m4a')).toBe('AudioLines pink')
    expect(look('IMG_1.HEIC')).toBe('file-tree-builtin-image pink')
  })

  it('falls back to a grey page', () => {
    expect(look('Makefile')).toBe('file-tree-builtin-default gray')
    expect(look('thing.unknown')).toBe('file-tree-builtin-default gray')
  })
})
