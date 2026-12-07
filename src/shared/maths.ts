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
    (match, display: string | undefined, inline: string | undefined, at: number) => {
      // Empty, `$$` would pair up with the next dollar instead.
      if (inCode(at) || !(display ?? inline)!.trim()) return match
      if (inline !== undefined) return `$${inline.trim()}$`
      const end = at + match.length
      const lineEnd = markdown.indexOf('\n', end)
      const before = markdown.slice(markdown.lastIndexOf('\n', at - 1) + 1, at)
      return displayMath(display!, before, markdown.slice(end, lineEnd === -1 ? undefined : lineEnd))
    },
  )
}

/**
 * `\[…\]` as `$$…$$`, without moving it out of the list item, quote or table cell it's in.
 * `before` and `after` are the text on its line before and after it.
 * - On one line, it stays within its line, which `settleMath` makes display maths.
 * - Over several lines, each `$$` goes on a line of its own, or remark-math would read on to the
 *   end of the reply. A line that has to be added starts with the indent or `>` of the lines
 *   around it.
 */
function displayMath(tex: string, before: string, after: string): string {
  if (!tex.includes('\n')) return `$$${tex.trim()}$$`
  const prefix = (line: string): string => /^[ \t>]*/.exec(line)![0]
  const lines = tex.split('\n')
  const inner = prefix(lines[1]!)
  const last = lines.pop()!
  const closing = prefix(last)
  const out = [/^[ \t>]*$/.test(before) ? '$$' : `\n${inner}$$`]
  if (lines[0]!.trim()) out.push(inner + lines[0]!.trim())
  out.push(...lines.slice(1))
  if (last.slice(closing.length).trim()) out.push(last.trimEnd())
  out.push(`${closing}$$`)
  return out.join('\n') + (after.trim() ? `\n${closing}` : '')
}

/**
 * Where each `\[…\]` outside code is in `markdown`, which `tree` was parsed from; one that isn't
 * closed yet reaches the end. Until `normalizeMath` makes it maths, Markdown reads it as text, so a
 * line in it that starts like a list item (`+ b`) would start a new block.
 */
export function bracketMathRanges(markdown: string, tree: Root): [number, number][] {
  if (!markdown.includes('\\[')) return []
  const code = codeRanges(tree)
  return [...markdown.matchAll(/\\\[[\s\S]*?(?:\\\]|$)/g)]
    .filter(({ index }) => !code.some(([start, end]) => index >= start && index < end))
    .map(({ index, 0: match }) => [index, index + match.length])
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
  const start = node.position?.start.offset
  const end = node.position?.end.offset
  if (start == null || end == null) return true
  // From the source: remark-math drops a space at each end of `$ 5 and $`.
  return /\s/.test(source[start + 1]!) || /\s/.test(source[end - 2]!) || /\d/.test(source[end] ?? '')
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
