import { describe, expect, it } from 'vitest'
import { markdownToPlainText } from './plain-text'

describe('markdownToPlainText', () => {
  it('drops emphasis, headings and inline code marks, keeping paragraphs apart', () => {
    expect(markdownToPlainText('# Plan\n\nThis is **bold**, _italic_, ~~gone~~ and `code`.\n\nNext  \nline')).toBe(
      'Plan\n\nThis is bold, italic, gone and code.\n\nNext\nline',
    )
  })

  it('keeps list markers, numbers and nesting', () => {
    expect(markdownToPlainText('- one\n- two\n  - deeper\n\n3. three\n4. four\n\n- [x] done\n- [ ] todo')).toBe(
      '• one\n• two\n  • deeper\n\n3. three\n4. four\n\n☑ done\n☐ todo',
    )
  })

  it('keeps blank lines between the items of a loose list', () => {
    expect(markdownToPlainText('1. First\n\n   More about it.\n\n2. Second')).toBe(
      '1. First\n\n   More about it.\n\n2. Second',
    )
  })

  it('writes a link’s address after its text, unless the text is the address', () => {
    expect(
      markdownToPlainText('See [the docs](https://example.com/docs), https://example.com and <me@example.com>.'),
    ).toBe('See the docs (https://example.com/docs), https://example.com and me@example.com.')
  })

  it('keeps code without its fences, indentation and all', () => {
    expect(markdownToPlainText('Run:\n\n```sh\n  pnpm test\n```\n\n    indented()')).toBe(
      'Run:\n\n  pnpm test\n\nindented()',
    )
  })

  it('separates table cells with tabs', () => {
    expect(markdownToPlainText('| Name | Cost |\n| --- | --- |\n| **Opus** | $5 |')).toBe('Name\tCost\nOpus\t$5')
  })

  it('leaves out rules and link definitions, and keeps a quote’s text and an image’s alt text', () => {
    expect(markdownToPlainText('> quoted\n\n---\n\n![a chart](chart.png)\n\n[ref]: https://example.com')).toBe(
      'quoted\n\na chart',
    )
  })

  it('leaves text with no Markdown in it alone', () => {
    expect(markdownToPlainText('Bonjour tout le monde')).toBe('Bonjour tout le monde')
  })

  it('keeps maths as its LaTeX, and prices as they are', () => {
    expect(markdownToPlainText('So $x^2$, or \\(y\\), for $5 and $10.\n\n$$\na + b\n$$')).toBe(
      'So $x^2$, or $y$, for $5 and $10.\n\n$$\na + b\n$$',
    )
  })
})
