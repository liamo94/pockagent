import { describe, expect, it } from 'vitest'
import type { Element as HastElement, Root as HastRoot } from 'hast'
import type { Nodes, Parent } from 'mdast'
import type { InlineMath } from 'mdast-util-math'
import { beforeUnhug, isDisplay, normalizeMath, parseMarkdown, rehypeMathBlocks, unhugDisplayMath } from './maths'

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
    expect(normalizeMath('Area: \\[\\pi r^2\\] done')).toBe('Area: $$\\pi r^2$$ done')
  })

  it('keeps \\[…\\] in its list item, quote or table cell', () => {
    const types = (markdown: string) => parseMarkdown(markdown).children.map((node) => node.type)
    expect(types('1. Step:\n   \\[\n   a = b\n   \\]\n2. Next')).toEqual(['list'])
    expect(normalizeMath('1. Step:\n   \\[\n   a = b\n   \\]')).toBe('1. Step:\n   $$\n   a = b\n   $$')
    expect(normalizeMath('> Then \\[\n> x = 1 \\] so')).toBe('> Then \n> $$\n> x = 1\n> $$\n>  so')
    expect(types('> Then \\[\n> x = 1 \\] so\n\nAfter')).toEqual(['blockquote', 'paragraph'])
    expect(types('| Rule | Formula |\n| --- | --- |\n| Square | \\[ x^2 \\] |\n| Cube | 3 |')).toEqual(['table'])
  })

  it('leaves empty brackets alone', () => {
    expect(normalizeMath('a \\( \\) b $5')).toBe('a \\( \\) b $5')
  })

  it('leaves code alone', () => {
    const code = 'Use `\\(` in a regex:\n\n```\nre = /\\(a\\)/\n```'
    expect(normalizeMath(code)).toBe(code)
  })

  it('leaves text without them alone', () => {
    expect(normalizeMath('Plain $x$ text')).toBe('Plain $x$ text')
  })
})

describe('unhugDisplayMath', () => {
  it('puts $$ that hugs display maths on lines of their own', () => {
    expect(normalizeMath('$$\\begin{aligned}\na &= b\n\\end{aligned}$$\n\nAfter')).toBe(
      '$$\n\\begin{aligned}\na &= b\n\\end{aligned}\n$$\n\nAfter',
    )
    // Only one end hugging; text after the closing $$ goes on a line after it.
    expect(normalizeMath('$$\\begin{x}\na\n$$\n')).toBe('$$\n\\begin{x}\na\n$$\n')
    expect(normalizeMath('$$\na\n\\end{x}$$ more\n')).toBe('$$\na\n\\end{x}\n$$\n more\n')
    // Each block in turn.
    expect(normalizeMath('$$a\nb$$\n\n$$c\nd$$\n')).toBe('$$\na\nb\n$$\n\n$$\nc\nd\n$$\n')
  })

  it('keeps it in its list item or quote', () => {
    expect(normalizeMath('- $$\\begin{a}\n  b\n  \\end{a}$$\n\nAfter')).toBe(
      '- $$\n  \\begin{a}\n  b\n  \\end{a}\n  $$\n\nAfter',
    )
    expect(normalizeMath('> $$x\n> y$$\n')).toBe('> $$\n> x\n> y\n> $$\n')
  })

  it('opens it straight away while it streams in', () => {
    expect(normalizeMath('$$\\begin{al')).toBe('$$\n\\begin{al')
    expect(normalizeMath('$$\\begin{aligned}\na &= b\n\\end{aligned}$')).toBe(
      '$$\n\\begin{aligned}\na &= b\n\\end{aligned}$',
    )
  })

  it('leaves alone $$ that doesn’t hug, $$…$$ within a line, and code', () => {
    for (const text of ['$$\na\n$$\n', '$$x$$ and $$y$$\n', '```\n$$a\nb$$\n```\n', '`$$a`\n']) {
      expect(normalizeMath(text)).toBe(text)
    }
    // Code after a fixed block isn't maths any more, so it's left alone too.
    expect(normalizeMath('$$a\nb$$\n\n```\n$$c\nd$$\n```\n')).toBe('$$\na\nb\n$$\n\n```\n$$c\nd$$\n```\n')
  })

  it('says where it added text, to find offsets in the original', () => {
    const markdown = '$$a\nb$$\n\nAfter'
    const { text, added } = unhugDisplayMath(markdown)
    expect(beforeUnhug(text.indexOf('After'), added)).toBe(markdown.indexOf('After'))
  })

  it('renders as one maths block, with the rest of the reply after it', () => {
    const tree = parseMarkdown('$$\\begin{aligned}\na &= b\n\\end{aligned}$$\n\nAfter')
    expect(tree.children.map((node) => node.type)).toEqual(['math', 'paragraph'])
    expect(tree.children[0]).toMatchObject({ value: '\\begin{aligned}\na &= b\n\\end{aligned}' })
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
    // remark-math drops a space at each end, so it's read from the source.
    expect(pieces('It costs $ 5 and $ 10.').every(([type]) => type === 'text')).toBe(true)
  })

  it('reads the backslash forms as maths', () => {
    expect(pieces('So \\(x\\) and \\[y\\]')).toEqual([
      ['text', 'So '],
      ['inlineMath', 'x'],
      ['text', ' and '],
      ['inlineMath', 'y'],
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
