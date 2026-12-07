import { describe, expect, it } from 'vitest'
import type { Element as HastElement, Root as HastRoot } from 'hast'
import type { Nodes, Parent } from 'mdast'
import type { InlineMath } from 'mdast-util-math'
import { isDisplay, normalizeMath, parseMarkdown, rehypeMathBlocks } from './maths'

/** The maths and text in a reply, in order, as [type, value]. */
function pieces(markdown: string): [string, string][] {
  const out: [string, string][] = []
  const walk = (node: Nodes): void => {
    if (node.type === 'inlineMath' || node.type === 'math' || node.type === 'text') out.push([node.type, node.value])
    if ('children' in node) node.children.forEach((child) => walk(child as Nodes))
  }
  walk(parseMarkdown(markdown))
  return out
}

describe('normalizeMath', () => {
  it('turns \\(…\\) into inline maths and \\[…\\] into display maths', () => {
    expect(normalizeMath('So \\( x^2 \\) grows.')).toBe('So $x^2$ grows.')
    expect(normalizeMath('Area:\n\\[\n\\pi r^2\n\\]\nDone.')).toBe('Area:\n$$\n\\pi r^2\n$$\nDone.')
    expect(normalizeMath('Area: \\[\\pi r^2\\] done')).toBe('Area: \n$$\n\\pi r^2\n$$\n done')
  })

  it('leaves code alone', () => {
    const code = 'Use `\\(` in a regex:\n\n```\nre = /\\(a\\)/\n```'
    expect(normalizeMath(code)).toBe(code)
  })

  it('leaves text without them alone', () => {
    expect(normalizeMath('Plain $x$ text')).toBe('Plain $x$ text')
  })
})

describe('parseMarkdown', () => {
  it('reads $…$ and $$…$$ as maths', () => {
    expect(pieces('Then $x^2$ and $$y$$.')).toEqual([
      ['text', 'Then '],
      ['inlineMath', 'x^2'],
      ['text', ' and '],
      ['inlineMath', 'y'],
      ['text', '.'],
    ])
    expect(pieces('$$\na + b\n$$')).toEqual([['math', 'a + b']])
  })

  it('makes $$…$$ within a line display maths', () => {
    const tree = parseMarkdown('See $$x^2$$ here, and $y$.')
    const maths = (tree.children[0] as Parent).children.filter((n) => n.type === 'inlineMath')
    expect(maths.map((n) => isDisplay(n as InlineMath))).toEqual([true, false])
  })

  it('leaves prices as text', () => {
    expect(
      pieces('It costs $5 and $10.')
        .map(([, value]) => value)
        .join(''),
    ).toBe('It costs $5 and $10.')
    expect(pieces('From $5 to $6.').every(([type]) => type === 'text')).toBe(true)
    expect(pieces('Either $5/$6 each.').every(([type]) => type === 'text')).toBe(true)
  })

  it('reads the backslash forms as maths', () => {
    expect(pieces('So \\(x\\) and \\[y\\]')).toEqual([
      ['text', 'So '],
      ['inlineMath', 'x'],
      ['text', ' and'],
      ['math', 'y'],
    ])
  })
})

describe('rehypeMathBlocks', () => {
  it('wraps display maths with its LaTeX, from the MathML annotation', () => {
    const text = (value: string) => ({ type: 'text' as const, value })
    const el = (tagName: string, className: string[], children: HastElement['children']): HastElement => ({
      type: 'element',
      tagName,
      properties: { className },
      children,
    })
    const display = el(
      'span',
      ['katex-display'],
      [el('span', ['katex'], [el('math', [], [el('semantics', [], [el('annotation', [], [text('x^2')])])])])],
    )
    const inline = el('span', ['katex'], [text('y')])
    const tree: HastRoot = { type: 'root', children: [el('p', [], [inline]), display] }
    rehypeMathBlocks()(tree)
    expect(tree.children[0]).toEqual(el('p', [], [inline]))
    expect(tree.children[1]).toEqual({
      type: 'element',
      tagName: 'math-block',
      properties: { dataTex: 'x^2' },
      children: [display],
    })
  })
})
