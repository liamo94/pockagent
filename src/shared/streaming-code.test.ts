import { describe, expect, it } from 'vitest'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { codeChunks, fencedCode, streamingCode } from './streaming-code'

/** The first block of `markdown` as the real parser reads it, if it's code. */
function parsed(markdown: string): { lang?: string; value: string } | null {
  const node = fromMarkdown(markdown).children[0]
  return node?.type === 'code' ? { lang: node.lang ?? undefined, value: node.value } : null
}

const BLOCK = '````ts title="a.ts"\nconst a = 1\n\n  indented\n```\n````\n\nAfter\n'

describe('streamingCode', () => {
  it('streams a code block a run of lines at a time, but not a ```math one, which is maths', () => {
    expect(streamingCode('```py\nx = 1\n')).toEqual({ language: 'py', code: 'x = 1\n', end: null })
    expect(streamingCode('```math\nx^2 +\n')).toBeNull()
    expect(streamingCode('Text')).toBeNull()
  })
})

describe('fencedCode', () => {
  it('reads the language, the code and where the block ends', () => {
    expect(fencedCode(BLOCK)).toEqual({
      language: 'ts',
      code: 'const a = 1\n\n  indented\n```\n',
      end: BLOCK.indexOf('\n\nAfter') + 1,
    })
    expect(fencedCode('~~~\n``` not a fence here\n~~~~\n')).toEqual({
      code: '``` not a fence here\n',
      end: 30,
    })
  })

  it('is open until its closing fence’s line ends', () => {
    expect(fencedCode('```py\nx = 1\ny')).toEqual({ language: 'py', code: 'x = 1\ny', end: null })
    // A last line that could still close it is left out.
    expect(fencedCode('```\nx\n``')).toEqual({ code: 'x\n', end: null })
    expect(fencedCode('```\nx\n```')).toEqual({ code: 'x\n', end: null })
    expect(fencedCode('```\nx\n```\n')?.end).toBe(10)
  })

  it('takes the opening fence’s indent off each line', () => {
    expect(fencedCode('  ```\n    a\n b\nc\n  ```\n')?.code).toBe('  a\nb\nc\n')
  })

  it('leaves out what isn’t a fenced code block', () => {
    expect(fencedCode('Text\n```\n')).toBeNull()
    expect(fencedCode('    ```\ncode\n')).toBeNull()
    expect(fencedCode('``\nx\n')).toBeNull()
    expect(fencedCode('```a`b\nx\n')).toBeNull()
    // Its opening line could still change.
    expect(fencedCode('```t')).toBeNull()
    // The parser decodes these; leave them to it.
    expect(fencedCode('```c\\+\\+\nx\n')).toBeNull()
  })

  it('reads the code the way the parser does as it streams in', () => {
    const text = '  ~~~~js extra words\n  function a() {\n    return `~~~`\n  }\n~~~\n   ~~~~~\n\nAfter'
    for (let end = 1; end <= text.length; end++) {
      const prefix = text.slice(0, end)
      const fenced = fencedCode(prefix)
      if (!fenced) continue
      // A last line that may become the closing fence is left out, so leave it out of the parse too.
      const last = prefix.slice(prefix.lastIndexOf('\n') + 1)
      const block =
        fenced.end !== null
          ? prefix.slice(0, fenced.end)
          : /^ {0,3}~+[ \t]*$/.test(last)
            ? prefix.slice(0, -last.length)
            : prefix
      const real = parsed(block)!
      expect(fenced.language, JSON.stringify(prefix)).toBe(real.lang)
      // The parser drops the newline at the end.
      expect(fenced.code.replace(/\n$/, ''), JSON.stringify(prefix)).toBe(real.value)
    }
  })
})

/** Lines of made-up code: `count` functions of `size` lines, a blank line between them. */
const functions = (count: number, size: number): string =>
  Array.from({ length: count }, (_, i) => `function f${i}() {\n${'  step()\n'.repeat(size - 2)}}\n`).join('\n')

describe('codeChunks', () => {
  it('gives the code back joined up', () => {
    const code = functions(12, 9)
    expect(codeChunks(code).join('')).toBe(code)
    expect(codeChunks('')).toEqual([''])
  })

  it('cuts where a function starts, once a run has 20 lines', () => {
    // Each function and its blank line is 10 lines, so runs are two functions long.
    const chunks = codeChunks(functions(6, 9))
    expect(chunks).toHaveLength(3)
    for (const chunk of chunks) expect(chunk.startsWith('function')).toBe(true)
    // Not before an indented line, even after a blank one.
    expect(codeChunks('x\n'.repeat(25) + '\n  indented\n')).toHaveLength(1)
  })

  it('cuts at 100 lines when there’s nowhere better', () => {
    const chunks = codeChunks('x\n'.repeat(250))
    expect(chunks.map((c) => c.split('\n').length - 1)).toEqual([100, 100, 50])
  })

  it('keeps every run but the last the same as code streams in', () => {
    const code = functions(8, 13) + 'x\n'.repeat(150)
    let before: string[] = []
    for (let end = 0; end <= code.length; end++) {
      const chunks = codeChunks(code.slice(0, end))
      expect(chunks.slice(0, before.length - 1)).toEqual(before.slice(0, -1))
      before = chunks
    }
  })
})
