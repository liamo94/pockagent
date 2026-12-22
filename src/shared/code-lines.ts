import type { ElementContent, Root, RootContent } from 'hast'

/** How many columns a tab takes in a code block or a diff; `tab-size` in styles.css matches. */
export const TAB_SIZE = 4

/**
 * Splits highlighted code into its lines. A highlighted span that runs over several lines (a long
 * comment or string) is cut at each line end and carried on in the next line, so every line keeps
 * its colours. Each line but the last keeps its `\n`, so the text reads the same joined up.
 */
export function splitLines(nodes: ElementContent[]): ElementContent[][] {
  const lines: ElementContent[][] = [[]]
  for (const node of nodes) {
    const pieces: ElementContent[] =
      node.type === 'text'
        ? node.value.split('\n').map((part, i, parts) => ({
            type: 'text',
            value: i < parts.length - 1 ? `${part}\n` : part,
          }))
        : node.type === 'element'
          ? splitLines(node.children).map((children) => ({ ...node, children }))
          : [node]
    pieces.forEach((piece, i) => {
      if (i > 0) lines.push([])
      if (!isEmpty(piece)) lines.at(-1)!.push(piece)
    })
  }
  return lines
}

const isEmpty = (node: ElementContent): boolean =>
  (node.type === 'text' && node.value === '') || (node.type === 'element' && node.children.length === 0)

const textOf = (nodes: ElementContent[]): string =>
  nodes
    .map((node) => (node.type === 'text' ? node.value : node.type === 'element' ? textOf(node.children) : ''))
    .join('')

/** How far `line` is indented, in columns, with tabs reaching the next tab stop. */
export function indentOf(line: string): number {
  let columns = 0
  for (const char of line) {
    if (char === ' ') columns++
    else if (char === '\t') columns += TAB_SIZE - (columns % TAB_SIZE)
    else break
  }
  return columns
}

/**
 * A rehype plugin, run after highlighting, that puts each line of a code block in its own
 * `span.code-line`, with its indent as `--indent`. Wrapped, a line's continuation then lines up a
 * little past where its text starts (styles.css), so one long line doesn't look like two.
 */
export function rehypeCodeLines() {
  return (tree: Root): void => {
    const visit = (node: Root | RootContent, parent?: Root | RootContent): void => {
      if (node.type !== 'root' && node.type !== 'element') return
      // Only a code block's code: inline `code` stays as it is.
      if (
        node.type === 'element' &&
        node.tagName === 'code' &&
        parent?.type === 'element' &&
        parent.tagName === 'pre'
      ) {
        const lines = splitLines(node.children)
        // The text ends with a newline, which leaves an empty line after it.
        if (lines.length > 1 && lines.at(-1)!.length === 0) lines.pop()
        node.children = lines.map((children) => ({
          type: 'element',
          tagName: 'span',
          properties: { className: ['code-line'], style: `--indent: ${indentOf(textOf(children))}` },
          children,
        }))
        return
      }
      node.children.forEach((child) => visit(child, node))
    }
    visit(tree)
  }
}
