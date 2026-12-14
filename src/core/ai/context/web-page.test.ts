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
    expect(text).toContain('- One\n- Two')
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

  it('keeps the links in a table’s cells', () => {
    const html = article(
      `<p>${words(80)}</p><table><tr><th>Story</th><th>Points</th></tr>` +
        `<tr><td><a href="https://news.example/item?id=1">First | story</a> (example.org)</td><td>40</td></tr>` +
        `<tr><td><a href="/item?id=2">Second</a> <a href="javascript:vote()">vote</a> <a href="/x"></a></td><td>12</td></tr></table>`,
    )
    const { text } = readPage(html, 'https://news.example/')
    expect(text).toContain('| [First \\| story](https://news.example/item?id=1) (example.org) | 40 |')
    expect(text).toContain('| [Second](https://news.example/item?id=2) vote | 12 |')
  })

  it('leaves out what costs tokens and tells the model nothing', () => {
    const html = article(
      `<p>${words(80)}</p>` +
        `<h2><a href="#install"></a>Install</h2>` +
        `<p>Read <a href="/wiki/Foo_(bar)" title="Foo (bar)">Foo</a> or <a href="javascript:void(0)">this</a>.</p>` +
        `<p><img src="https://cdn.example.com/${'x'.repeat(200)}.png" alt="A diagram of the loop"></p>` +
        `<p><img src="https://cdn.example.com/spacer.gif"></p>` +
        `<ol start="3"><li>Three</li><li>Four</li></ol>`,
    )
    const { text } = readPage(html, 'https://example.com/post')
    expect(text).toContain('## Install')
    expect(text).not.toContain('#install')
    expect(text).toContain('[Foo](https://example.com/wiki/Foo_\\(bar\\))')
    expect(text).not.toContain('"Foo (bar)"')
    expect(text).toContain('or this.')
    expect(text).toContain('[Image: A diagram of the loop]')
    expect(text).not.toContain('cdn.example.com')
    expect(text).toContain('3. Three\n4. Four')
  })

  it('reads a layout table as its contents, without empty rows and columns', () => {
    const html = `<html><head><title>News</title></head><body><table><tr><td>
      <table><tr><td></td><td>1.</td><td></td><td>First story</td></tr><tr><td></td><td></td><td></td></tr>
      <tr><td colspan="3"></td><td>40 points</td></tr><tr><td></td><td>2.</td><td></td><td>Second story</td></tr></table>
      <table><tr><td>Only</td></tr><tr><td>One column</td></tr></table>
      </td></tr></table></body></html>`
    const { text } = readPage(html, 'https://news.example.com/')
    expect(text).toContain('| 1. | First story |\n| --- | --- |\n|  | 40 points |\n| 2. | Second story |')
    expect(text).toContain('Only\n\nOne column')
    expect(text.match(/\|/g)?.length).toBe(12)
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

  it('reads the character set from the page when the header doesn’t say', async () => {
    const latin1 = (text: string): Uint8Array => Uint8Array.from(text, (c) => c.charCodeAt(0))
    const html = article(`<p>Caf\u00e9 cr\u00e8me. ${words(80)}</p>`).replace(
      '<head>',
      '<head><meta charset="iso-8859-1">',
    )
    const fetch = async (): Promise<Response> => {
      const response = new Response(latin1(html), { headers: { 'content-type': 'text/html' } })
      Object.defineProperty(response, 'url', { value: 'https://example.fr/' })
      return response
    }
    const fetched = await fetchLink('https://example.fr/', fetch)
    expect(fetched.kind === 'page' && fetched.text).toContain('Café crème.')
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

  it('never names a linked file so that opening it runs it', async () => {
    const script = await fetchLink(
      'https://example.com/run.command',
      answer('open -a Calculator', 'text/plain', { url: 'https://example.com/run.command' }),
    )
    expect(script).toMatchObject({ kind: 'file', name: 'run.command.txt' })
    const odd = await fetchLink(
      'https://example.com/a%ZZ',
      answer('hello', 'text/plain', { url: 'https://example.com/50%25%2Fx%ZZ' }),
    )
    expect(odd).toMatchObject({ kind: 'file', name: '50%25%2Fx%ZZ.txt' })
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

  it('for fetch_page, follows redirects only within the site (Review 1)', async () => {
    // A site that redirects: http to https and on within itself, then out to another site.
    const routes: Record<string, string> = {
      'http://example.com/old': 'https://www.example.com/new',
      'https://www.example.com/new': '/post',
      'https://example.com/away': 'https://evil.example/?leak=1',
    }
    const asked: { url: string; redirect?: RequestInit['redirect'] }[] = []
    const site = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url = String(input)
      asked.push({ url, redirect: init?.redirect })
      const to = routes[url]
      if (to) return new Response(null, { status: 302, headers: { location: to } })
      return new Response(article(words(50)), { headers: { 'content-type': 'text/html' } })
    }
    const page = await fetchLink('http://example.com/old', site, { sameSite: true })
    expect(page.kind).toBe('page')
    expect(asked.map((a) => a.url)).toEqual([
      'http://example.com/old',
      'https://www.example.com/new',
      'https://www.example.com/post',
    ])
    expect(asked.every((a) => a.redirect === 'manual')).toBe(true)
    asked.length = 0
    await expect(fetchLink('https://example.com/away', site, { sameSite: true })).rejects.toThrow(
      'example.com redirects to https://evil.example/?leak=1, another site. Fetch that link to read it.',
    )
    // The other site was never asked.
    expect(asked.map((a) => a.url)).toEqual(['https://example.com/away'])
  })

  it('stops when you stop it, rather than saying the site couldn’t be reached', async () => {
    const stop = new AbortController()
    const hangs = (_: unknown, init?: RequestInit): Promise<Response> =>
      new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)))
    const fetching = fetchLink('https://example.com/x', hangs, { signal: stop.signal })
    stop.abort()
    await expect(fetching).rejects.toThrow(/abort/i)
  })
})

describe('fetchLink with JavaScript (9.20)', () => {
  const shell = '<html><head><title>App</title></head><body><div id="root"></div></body></html>'
  const built = article(`<p>${words(80)}</p>`, 'Built')

  it('loads a thin page again with its scripts run, staying on the site for fetch_page', async () => {
    const asked: [string, boolean][] = []
    const fetched = await fetchLink(
      'https://app.example.com/',
      answer(shell, 'text/html', { url: 'https://app.example.com/' }),
      {
        sameSite: true,
        render: async (url, { sameSite }) => {
          asked.push([url, sameSite])
          return { html: built, url: 'https://app.example.com/home' }
        },
      },
    )
    expect(asked).toEqual([['https://app.example.com/', true]])
    expect(fetched).toMatchObject({
      kind: 'page',
      info: { url: 'https://app.example.com/home', title: 'Built | Blog', ranScripts: true },
    })
    expect(fetched.kind === 'page' && fetched.info.thin).toBeFalsy()
    expect(fetched.kind === 'page' && fetched.text).toContain('word79')
  })

  it('never runs a page with enough text, and keeps the plain one when running doesn’t help', async () => {
    let rendered = 0
    const render = async () => {
      rendered++
      return { html: shell, url: 'https://example.com/post' }
    }
    await fetchLink('https://example.com/p', answer(built, 'text/html'), { render })
    expect(rendered).toBe(0)
    const thin = await fetchLink('https://example.com/p', answer(article('<p>Sign in</p>'), 'text/html'), { render })
    expect(rendered).toBe(1)
    // Still thin, but it was tried: the chip says it needs more than JavaScript.
    expect(thin).toMatchObject({ kind: 'page', info: { thin: true, ranScripts: true } })
    expect(thin.kind === 'page' && thin.text).toContain('Sign in')
  })

  it('keeps the plain page when the window can’t load it or scripts are off', async () => {
    for (const render of [async () => null, async () => Promise.reject(new Error('crashed'))]) {
      const fetched = await fetchLink('https://app.example.com/', answer(shell, 'text/html'), { render })
      expect(fetched).toMatchObject({ kind: 'page', info: { thin: true } })
      expect(fetched.kind === 'page' && fetched.info.ranScripts).toBeUndefined()
    }
  })

  it('stops when you stop it while the page loads', async () => {
    const stop = new AbortController()
    const fetching = fetchLink('https://app.example.com/', answer(shell, 'text/html'), {
      signal: stop.signal,
      render: (_url, { signal }) =>
        new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(signal.reason))),
    })
    setTimeout(() => stop.abort(), 10)
    await expect(fetching).rejects.toThrow(/abort/i)
  })
})
