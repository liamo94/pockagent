import { describe, expect, it } from 'vitest'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { gfm } from 'micromark-extension-gfm'
import { crossesBlocks, MarkdownBlocks } from './markdown-blocks'
import { parseMarkdown } from './maths'

/** Parsed nodes without their positions, to compare splitting against parsing whole. */
const strip = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(strip)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value)
            .filter(([key]) => key !== 'position')
            .map(([key, v]) => [key, strip(v)]),
        )
      : value

/** The parsed tree's blocks, without positions. */
const tree = (markdown: string): unknown[] =>
  strip(fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] }).children) as []

const SAMPLE = `# A heading

A paragraph that runs
over two lines, with **bold** and \`code\`.

- one
- two

  still two
  - nested

1. first
2. second

\`\`\`ts
const a = 1

const b = 2
\`\`\`

    indented code

| a | b |
| - | - |
| 1 | 2 |

> quoted
lazily continued

> another quote

Setext heading
--------------

***

<div>
html
</div>

A paragraph
# interrupted by a heading
- and a list
Last line

1. A loose list

2. whose next item starts with a number

- [ ] a task
- [x] done`

describe('MarkdownBlocks', () => {
  it('splits a finished reply into its top-level blocks', () => {
    const { done, last } = new MarkdownBlocks().split('# Title\n\nSome text.\n\n- a\n- b\n\nEnd\n')
    expect(done).toEqual(['# Title\n\n', 'Some text.\n\n', '- a\n- b\n\n'])
    expect(last).toBe('End\n')
  })

  it('keeps display maths with a blank line in it as one block', () => {
    const { done, last } = new MarkdownBlocks().split('$$\na\n\nb\n$$\n\nAfter\n')
    expect(done).toEqual(['$$\na\n\nb\n$$\n\n'])
    expect(last).toBe('After\n')
  })

  it('keeps \\[…\\] as one block, though a line in it looks like a list item', () => {
    const text = 'Intro\n\n\\[\nx = a\n+ b\n\\]\n\nAfter\n'
    const streamed = new MarkdownBlocks()
    for (let end = 1; end < text.length; end++) streamed.split(text.slice(0, end))
    expect(streamed.split(text)).toEqual({ done: ['Intro\n\n', '\\[\nx = a\n+ b\n\\]\n\n'], last: 'After\n' })
    // Not yet closed, it holds the blocks after it back.
    expect(new MarkdownBlocks().split('\\[\nx = a\n+ b\n\nMore\n')).toEqual({
      done: [],
      last: '\\[\nx = a\n+ b\n\nMore\n',
    })
    // In code it's only text.
    expect(new MarkdownBlocks().split('`\\[`\n\n- a\n\nEnd\n').done).toEqual(['`\\[`\n\n', '- a\n\n'])
  })

  it('keeps a code block with blank lines in it as one block', () => {
    const { done, last } = new MarkdownBlocks().split('```\na\n\nb\n```\n\nAfter\n')
    expect(done).toEqual(['```\na\n\nb\n```\n\n'])
    expect(last).toBe('After\n')
  })

  it('keeps an open code block as the last block, whatever is in it', () => {
    const text = 'Intro\n\n```md\n# Not a heading\n\n- not a list\n'
    expect(new MarkdownBlocks().split(text)).toEqual({
      done: ['Intro\n\n'],
      last: '```md\n# Not a heading\n\n- not a list\n',
    })
  })

  it('splits after display maths whose $$ hugs it, as it renders', () => {
    const text = 'Intro\n\n$$\\begin{aligned}\na\n\n&= b\n\\end{aligned}$$\n\n- a list\n\nEnd\n'
    const streamed = new MarkdownBlocks()
    // As the UI reads each block: with its maths normalised.
    const blocks = (markdown: string): unknown[] => strip(parseMarkdown(markdown).children) as []
    for (let end = 1; end <= text.length; end++) {
      const { done, last } = streamed.split(text.slice(0, end))
      expect([...done, last].flatMap(blocks), JSON.stringify(text.slice(0, end))).toEqual(blocks(text.slice(0, end)))
    }
    expect(streamed.split(text).done).toEqual([
      'Intro\n\n',
      '$$\\begin{aligned}\na\n\n&= b\n\\end{aligned}$$\n\n',
      '- a list\n\n',
    ])
  })

  it('waits for the line to end before a new block finishes the one above it', () => {
    const blocks = new MarkdownBlocks()
    // On its own, `#` is an empty heading; `#hashtag` is part of the paragraph.
    expect(blocks.split('Para\n#')).toEqual({ done: [], last: 'Para\n#' })
    expect(blocks.split('Para\n#hashtag')).toEqual({ done: [], last: 'Para\n#hashtag' })
    expect(blocks.split('Para\n# Heading\n')).toEqual({ done: ['Para\n'], last: '# Heading\n' })
  })

  it('gives the same blocks streamed a character at a time as parsing each prefix whole', () => {
    const blocks = new MarkdownBlocks()
    for (let end = 1; end <= SAMPLE.length; end++) {
      const text = SAMPLE.slice(0, end)
      const { done, last } = blocks.split(text)
      expect(done.join('') + last).toBe(text)
      expect([...done, last].flatMap(tree), `after ${JSON.stringify(text.slice(-20))}`).toEqual(tree(text))
    }
  })

  it('ends with the same blocks as splitting the whole reply at once', () => {
    const streamed = new MarkdownBlocks()
    for (let end = 1; end <= SAMPLE.length; end += 7) streamed.split(SAMPLE.slice(0, end))
    expect(streamed.split(SAMPLE)).toEqual(new MarkdownBlocks().split(SAMPLE))
  })

  it('starts again when the text no longer begins with the finished blocks', () => {
    const blocks = new MarkdownBlocks()
    blocks.split('One\n\nTwo\n\nThree')
    expect(blocks.split('Other\n\nTwo\n')).toEqual({ done: ['Other\n\n'], last: 'Two\n' })
  })

  it('splits an empty reply into one empty block', () => {
    expect(new MarkdownBlocks().split('')).toEqual({ done: [], last: '' })
  })
})

describe('crossesBlocks', () => {
  it('finds link definitions and footnotes', () => {
    expect(crossesBlocks('See [the docs][docs].\n\n[docs]: https://example.com')).toBe(true)
    expect(crossesBlocks('A claim.[^1]\n\n[^1]: A source.')).toBe(true)
    expect(crossesBlocks('- [x] done\n- [a link](https://example.com)')).toBe(false)
  })
})
