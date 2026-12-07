import type { Element as HastElement, Root as HastRoot } from 'hast'
import type { InlineMath } from 'mdast-util-math'
import type { Nodes, Parent, Root, Text } from 'mdast'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { mathFromMarkdown } from 'mdast-util-math'
import { gfm } from 'micromark-extension-gfm'
import { math } from 'micromark-extension-math'

/**
 * Maths in replies. Models write LaTeX between `$…$` and `$$…$$`, which remark-math reads, and
 * some write `\(…\)` and `\[…\]`, which Markdown would read as escaped brackets: those become
 * dollars first. A single `$` is also how prices are written, so `$…$` only counts as maths when
 * it can't be money (`settleMath`).
 */

/** The micromark and mdast extensions for GitHub-flavoured Markdown with maths. */
export const MARKDOWN_EXTENSIONS = {
  extensions: [gfm(), math()],
  mdastExtensions: [gfmFromMarkdown(), mathFromMarkdown()],
}

/** Parses a reply's Markdown the way the UI renders it: with maths, and prices left alone. */
export function parseMarkdown(markdown: string): Root {
  const text = normalizeMath(markdown)
  const tree = fromMarkdown(text, MARKDOWN_EXTENSIONS)
  settleMath(tree, text)
  return tree
}

/**
 * Turns `\[…\]` into display maths and `\(…\)` into inline maths that remark-math reads, outside
 * code.
 */
export function normalizeMath(markdown: string): string {
  if (!markdown.includes('\\(') && !markdown.includes('\\[')) return markdown
  const code = codeRanges(fromMarkdown(markdown, MARKDOWN_EXTENSIONS))
  const inCode = (at: number): boolean => code.some(([start, end]) => at >= start && at < end)
  return markdown.replace(
    /\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)/g,
    (match, display: string, inline: string, at: number) => {
      if (inCode(at)) return match
      if (inline !== undefined) return `$${inline.trim()}$`
      // On lines of its own, as LaTeX means it, with the line breaks Markdown needs around it.
      const before = at === 0 || markdown[at - 1] === '\n' ? '' : '\n'
      const after = markdown[at + match.length] === '\n' || at + match.length === markdown.length ? '' : '\n'
      return `${before}$$\n${display.trim()}\n$$${after}`
    },
  )
}

function codeRanges(node: Nodes): [number, number][] {
  if (node.type === 'code' || node.type === 'inlineCode') {
    const { start, end } = node.position ?? {}
    return start?.offset != null && end?.offset != null ? [[start.offset, end.offset]] : []
  }
  return 'children' in node ? node.children.flatMap((child) => codeRanges(child as Nodes)) : []
}

/**
 * Settles what remark-math read within lines, as LaTeX and Pandoc mean it. `source` is the
 * Markdown the tree came from.
 * - Single-dollar maths that's really money goes back to text, by Pandoc's rule: no space just
 *   inside the `$` signs, and no digit straight after the closing one. So `$5 and $10` stays
 *   text and `$x^2$` is maths.
 * - `$$…$$` is display maths, on a line of its own or not (`isDisplay`).
 */
export function settleMath(tree: Root, source: string): void {
  const visit = (node: Nodes): void => {
    if (!('children' in node)) return
    const parent = node as Parent
    parent.children = parent.children.map((child) => {
      if (child.type !== 'inlineMath') return child
      const doubled = source.startsWith('$$', child.position?.start.offset)
      // The classes remark-math gives display maths, which rehype-katex draws as display.
      if (doubled) child.data = { ...child.data, hProperties: { className: DISPLAY } } as InlineMath['data']
      return !doubled && isPrice(child, source) ? asText(child, source) : child
    }) as Parent['children']
    parent.children.forEach((child) => visit(child as Nodes))
  }
  visit(tree)
}

const DISPLAY = ['language-math', 'math-display']

/** Whether `settleMath` made this `$$…$$` within a line display maths. */
export const isDisplay = (node: InlineMath): boolean =>
  (node.data as { hProperties?: { className?: string[] } } | undefined)?.hProperties?.className === DISPLAY

function isPrice(node: InlineMath, source: string): boolean {
  const end = node.position?.end.offset
  return end == null || /^\s|\s$/.test(node.value) || /\d/.test(source[end] ?? '')
}

const asText = (node: InlineMath, source: string): Text => ({
  type: 'text',
  value: source.slice(node.position!.start.offset, node.position!.end.offset),
  position: node.position,
})

/**
 * A remark plugin for `settleMath`, run after remark-math. It reads the Markdown from the file
 * remark is working on.
 */
export function remarkSettleMath() {
  return (tree: Root, file: { value: unknown }): void => settleMath(tree, String(file.value))
}

/**
 * A rehype plugin, run after rehype-katex, that puts each piece of display maths in a
 * `math-block` element with its LaTeX as `data-tex`, for the UI's Copy LaTeX button. (Not a
 * `figure`: display maths can sit inside a paragraph.) KaTeX keeps the LaTeX in the
 * MathML it writes alongside, as an `annotation`.
 */
export function rehypeMathBlocks() {
  return (tree: HastRoot): void => {
    const visit = (node: HastRoot | HastElement): void => {
      node.children = node.children.map((child) => {
        if (child.type !== 'element') return child
        if (!hasClass(child, 'katex-display')) {
          visit(child)
          return child
        }
        const tex = annotation(child)
        return {
          type: 'element',
          tagName: 'math-block',
          properties: { dataTex: tex },
          children: [child],
        }
      }) as typeof node.children
    }
    visit(tree)
  }
}

const hasClass = (element: HastElement, name: string): boolean =>
  Array.isArray(element.properties.className) && element.properties.className.includes(name)

function annotation(element: HastElement): string {
  if (element.tagName === 'annotation')
    return element.children.map((child) => (child.type === 'text' ? child.value : '')).join('')
  for (const child of element.children) {
    if (child.type !== 'element') continue
    const found = annotation(child)
    if (found) return found
  }
  return ''
}
