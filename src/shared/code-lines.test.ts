import { describe, expect, it } from 'vitest'
import type { Element, ElementContent, Root } from 'hast'
import { indentOf, rehypeCodeLines, splitLines } from './code-lines'

const text = (value: string): ElementContent => ({ type: 'text', value })
const span = (className: string, ...children: ElementContent[]): Element => ({
  type: 'element',
  tagName: 'span',
  properties: { className: [className] },
  children,
})

describe('splitLines', () => {
  it('splits text at each newline, keeping it on the line it ends', () => {
    expect(splitLines([text('a\nb\n\nc')])).toEqual([[text('a\n')], [text('b\n')], [text('\n')], [text('c')]])
  })

  it('carries a highlighted span over the lines it runs across', () => {
    const comment = span('hljs-comment', text('/* one\ntwo */'))
    expect(splitLines([text('x '), comment, text(' y')])).toEqual([
      [text('x '), span('hljs-comment', text('/* one\n'))],
      [span('hljs-comment', text('two */')), text(' y')],
    ])
  })

  it('splits spans inside spans', () => {
    const outer = span('hljs-string', text('"a'), span('hljs-subst', text('${b\n}')), text('c"'))
    expect(splitLines([outer])).toEqual([
      [span('hljs-string', text('"a'), span('hljs-subst', text('${b\n')))],
      [span('hljs-string', span('hljs-subst', text('}')), text('c"'))],
    ])
  })

  it('leaves out the empty pieces either side of a newline', () => {
    expect(splitLines([span('k', text('a\n')), text('b')])).toEqual([[span('k', text('a\n'))], [text('b')]])
  })

  it('reads the same joined back up', () => {
    const nodes = [text('if (x) {\n  '), span('k', text('return')), text(' "a\nb"\n}\n')]
    const join = (n: ElementContent[]): string =>
      n.map((node) => (node.type === 'text' ? node.value : node.type === 'element' ? join(node.children) : '')).join('')
    expect(splitLines(nodes).map(join).join('')).toBe(join(nodes))
  })
})

describe('indentOf', () => {
  it('counts leading spaces, with tabs reaching the next tab stop', () => {
    expect(indentOf('    x')).toBe(4)
    expect(indentOf('\tx')).toBe(4)
    expect(indentOf('  \tx')).toBe(4)
    expect(indentOf('x  y')).toBe(0)
    expect(indentOf('   ')).toBe(3)
  })
})

describe('rehypeCodeLines', () => {
  const block = (...children: ElementContent[]): Root => ({
    type: 'root',
    children: [
      {
        type: 'element',
        tagName: 'pre',
        properties: {},
        children: [{ type: 'element', tagName: 'code', properties: {}, children }],
      },
    ],
  })
  const code = (tree: Root) => ((tree.children[0] as Element).children[0] as Element).children as Element[]

  it('puts each line of a code block in a span with its indent, dropping the empty last line', () => {
    const tree = block(text('def f():\n    return 1\n'))
    rehypeCodeLines()(tree)
    expect(code(tree)).toEqual([
      {
        type: 'element',
        tagName: 'span',
        properties: { className: ['code-line'], style: '--indent: 0' },
        children: [text('def f():\n')],
      },
      {
        type: 'element',
        tagName: 'span',
        properties: { className: ['code-line'], style: '--indent: 4' },
        children: [text('    return 1\n')],
      },
    ])
  })

  it('leaves inline code alone', () => {
    const inline: Root = {
      type: 'root',
      children: [
        {
          type: 'element',
          tagName: 'p',
          properties: {},
          children: [{ type: 'element', tagName: 'code', properties: {}, children: [text('a\nb')] }],
        },
      ],
    }
    const before = structuredClone(inline)
    rehypeCodeLines()(inline)
    expect(inline).toEqual(before)
  })
})
