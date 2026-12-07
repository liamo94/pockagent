import { describe, expect, it } from 'vitest'
import { fetchLink, readPage } from './web-page'

const article = (
  body: string,
  title = 'A post',
) => `<!doctype html><html><head><title>${title} | Blog</title></head><body>
  <nav><a href="/">Home</a> <a href="/about">About</a></nav>
  <article><h1>${title}</h1>${body}</article>
  <footer>© 2026 Blog. Subscribe to our newsletter.</footer></body></html>`

const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ')

/** A fetch that answers with one response, as if from `url` after any redirects. */
const answer =
  (body: string, contentType: string, { status = 200, url = 'https://example.com/post' } = {}) =>
  async (): Promise<Response> => {
    const response = new Response(body, { status, headers: { 'content-type': contentType } })
    Object.defineProperty(response, 'url', { value: url })
    return response
  }

describe('readPage', () => {
  it('keeps the article as Markdown, without the menus and footer', () => {
    const html = article(
      `<p>${words(80)}</p><h2>Part two</h2><ul><li>One</li><li>Two</li></ul>` +
        `<p>See <a href="/more">more</a>.</p><pre><code>const a = 1</code></pre>`,
    )
    const { info, text } = readPage(html, 'https://www.example.com/post')
    expect(info).toEqual({ url: 'https://www.example.com/post', title: 'A post | Blog', words: expect.any(Number) })
    expect(text).toContain('## Part two')
    expect(text).toContain('-   One')
    expect(text).toContain('[more](https://www.example.com/more)')
    expect(text).toContain('```\nconst a = 1\n```')
    expect(text).not.toContain('Subscribe')
    expect(text).not.toContain('About')
  })

  it('writes tables as Markdown tables', () => {
    const html = article(
      `<p>${words(80)}</p><table><tr><th>Plan</th><th>Price</th></tr><tr><td>Pro</td><td>$20</td></tr></table>`,
    )
    expect(readPage(html, 'https://example.com/').text).toContain('| Plan | Price |\n| --- | --- |\n| Pro | $20 |')
  })

  it('marks a page with hardly any text, which probably needs JavaScript', () => {
    const { info } = readPage(
      '<html><head><title>App</title></head><body><div id="root"></div></body></html>',
      'https://app.example.com/',
    )
    expect(info).toMatchObject({ title: 'App', words: 0, thin: true })
  })
})

describe('fetchLink', () => {
  it('reads a page, from where it ended up after redirects', async () => {
    const fetched = await fetchLink(
      'https://example.com/p',
      answer(article(`<p>${words(80)}</p>`), 'text/html; charset=utf-8'),
    )
    expect(fetched).toMatchObject({ kind: 'page', info: { url: 'https://example.com/post', title: 'A post | Blog' } })
  })

  it('attaches a link to a file as that file', async () => {
    const pdf = await fetchLink(
      'https://example.com/r',
      answer('%PDF-1.4', 'application/pdf', { url: 'https://example.com/report.pdf' }),
    )
    expect(pdf).toMatchObject({ kind: 'file', name: 'report.pdf', mediaType: 'application/pdf' })
    const json = await fetchLink(
      'https://api.example.com/v1',
      answer('{}', 'application/json', { url: 'https://api.example.com/v1' }),
    )
    expect(json).toMatchObject({ kind: 'file', name: 'v1.json' })
  })

  it('says why it couldn’t', async () => {
    await expect(fetchLink('ftp://example.com/x')).rejects.toThrow('isn’t a web address')
    await expect(fetchLink('https://example.com/x', answer('no', 'text/html', { status: 404 }))).rejects.toThrow(
      'example.com said 404',
    )
    await expect(fetchLink('https://example.com/x', answer('x', 'video/mp4'))).rejects.toThrow('video/mp4')
    const offline = async (): Promise<Response> => {
      throw new TypeError('fetch failed')
    }
    await expect(fetchLink('https://example.com/x', offline)).rejects.toThrow('couldn’t be reached')
  })
})
