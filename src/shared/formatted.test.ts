import { describe, expect, it } from 'vitest'
import { markdownToHtml } from './formatted'

/** The HTML without the charset declaration it starts with. */
const html = (markdown: string): string => markdownToHtml(markdown).replace('<meta charset="utf-8">', '')

describe('markdownToHtml', () => {
  it('says it’s UTF-8, so other apps read it right', () => {
    expect(markdownToHtml('café').startsWith('<meta charset="utf-8">')).toBe(true)
  })

  it('formats headings, paragraphs and emphasis', () => {
    expect(html('# Title\n\nSome **bold**, *italic* and ~~gone~~ text.')).toBe(
      '<h1>Title</h1><p>Some <strong>bold</strong>, <em>italic</em> and <del>gone</del> text.</p>',
    )
  })

  it('escapes text, and shows raw HTML as text', () => {
    expect(html('a < b & "c"')).toBe('<p>a &lt; b &amp; &quot;c&quot;</p>')
    expect(html('<script>alert(1)</script>')).toBe('<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>')
  })

  it('makes lists, keeping where a numbered one starts and its ticks', () => {
    expect(html('- one\n- two')).toBe('<ul><li>one</li><li>two</li></ul>')
    expect(html('3. three\n4. four')).toBe('<ol start="3"><li>three</li><li>four</li></ol>')
    expect(html('- [x] done\n- [ ] not yet')).toBe('<ul><li>☑ done</li><li>☐ not yet</li></ul>')
  })

  it('puts code in a monospace box, without colours', () => {
    const code = html('```ts\nconst a = 1 < 2\n```')
    expect(code).toMatch(/^<pre style="font-family: [^"]*monospace[^"]*background: #f4f5f5[^"]*"><code>/)
    expect(code).toContain('const a = 1 &lt; 2')
    expect(code).not.toContain('hljs')
    expect(html('Run `npm test`.')).toMatch(/<code style="font-family: [^"]*">npm test<\/code>/)
  })

  it('keeps maths as its LaTeX', () => {
    expect(html('Where $x^2$ grows.')).toBe('<p>Where $x^2$ grows.</p>')
    expect(html('$$\nE = mc^2\n$$')).toContain('$$<br>E = mc^2<br>$$')
  })

  it('makes tables, aligned as written', () => {
    const table = html('| a | b |\n| - | -: |\n| 1 | 2 |')
    expect(table).toContain('<table style="border-collapse: collapse;">')
    expect(table).toMatch(/<th style="[^"]*">a<\/th>/)
    expect(table).toMatch(/<td style="[^"]*text-align: right;">2<\/td>/)
  })

  it('keeps web and mail links, and only the text of others', () => {
    expect(html('[docs](https://example.com/docs)')).toBe('<p><a href="https://example.com/docs">docs</a></p>')
    expect(html('[mail](mailto:a@example.com)')).toBe('<p><a href="mailto:a@example.com">mail</a></p>')
    expect(html('[run](javascript:alert(1))')).toBe('<p>run</p>')
    expect(html('[file](file:///etc/hosts)')).toBe('<p>file</p>')
    expect(html('See [the docs][d].\n\n[d]: https://example.com')).toBe(
      '<p>See <a href="https://example.com">the docs</a>.</p>',
    )
  })

  it('takes an image written into the reply, and links to one from the web', () => {
    expect(html('![dot](data:image/png;base64,AAAA)')).toBe('<p><img src="data:image/png;base64,AAAA" alt="dot"></p>')
    expect(html('![a cat](https://example.com/cat.jpg)')).toBe('<p><a href="https://example.com/cat.jpg">a cat</a></p>')
  })
})
