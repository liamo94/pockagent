import { describe, expect, it } from 'vitest'
import type { Element, ElementContent, Root } from 'hast'
import type { Link, Nodes, Root as MdRoot } from 'mdast'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { gfm } from 'micromark-extension-gfm'
import { checkLink, linkKind, rehypeCodeLinks, remarkBareDomains } from './links'

const warning = (href: string, text: string) => checkLink(href, text).warning

describe('linkKind', () => {
  it('sorts links by what opening them does', () => {
    expect(linkKind('https://example.com')).toBe('web')
    expect(linkKind('http://example.com')).toBe('web')
    expect(linkKind('mailto:sam@example.com')).toBe('mail')
    expect(linkKind('file:///Users/sam/notes.txt')).toBe('file')
    expect(linkKind('vscode://file/Users/sam/a.ts')).toBe('app')
    expect(linkKind('javascript:alert(1)')).toBe('blocked')
    expect(linkKind('data:text/html,hi')).toBe('blocked')
    expect(linkKind('not a link')).toBe('blocked')
  })
})

describe('checkLink', () => {
  it('shows the address, and where it goes', () => {
    expect(checkLink('https://Example.com/a?b=1', 'the docs')).toEqual({
      kind: 'web',
      address: 'https://example.com/a?b=1',
      destination: 'example.com',
      warning: null,
    })
    expect(checkLink('mailto:sam@example.com', 'Sam').destination).toBe('sam@example.com')
    expect(checkLink('vscode://file/a.ts', 'open it').destination).toBe('vscode')
    expect(checkLink('file:///tmp/my%20notes.md', 'notes').destination).toBe('/tmp/my notes.md')
  })

  it('warns when the text names another site', () => {
    expect(warning('https://paypa1-login.net/x', 'paypal.com')).toBe('It says paypal.com but goes to paypa1-login.net.')
    expect(warning('https://paypal.com.evil.net', 'https://paypal.com')).toBe(
      'It says paypal.com but goes to paypal.com.evil.net.',
    )
    expect(warning('https://evil.example', 'www.github.com/sam')).toBe(
      'It says www.github.com but goes to evil.example.',
    )
  })

  it("doesn't warn when the text is the same site, or isn't an address", () => {
    expect(warning('https://www.example.com/docs', 'example.com')).toBeNull()
    expect(warning('https://docs.example.com/a', 'example.com/a')).toBeNull()
    expect(warning('https://example.com', 'docs.example.com')).toBeNull()
    expect(warning('https://github.com/sam/repo/blob/main/README.md', 'README.md')).toBeNull()
    expect(warning('https://nodejs.org', 'Node.js')).toBeNull()
    expect(warning('https://evil.example', 'the docs')).toBeNull()
  })

  it('warns about a user name before an @', () => {
    expect(warning('https://google.com@evil.example/login', 'Google')).toBe(
      'It goes to evil.example: “google.com@” before it is only a user name.',
    )
  })

  it('warns about look-alike letters, shown as browsers show them', () => {
    const check = checkLink('https://аpple.com/id', 'Apple ID')
    expect(check.destination).toBe('xn--pple-43d.com')
    expect(check.warning).toContain('xn--pple-43d.com')
    // As it comes out of Markdown.
    expect(warning('https://%D0%B0pple.com/id', 'Apple ID')).toContain('xn--pple-43d.com')
    expect(warning('https://пример.рф', 'пример')).toBeNull()
    expect(warning('https://münchen.de', 'München')).toBeNull()
  })

  it('warns when a mail link writes to someone other than the text says', () => {
    expect(warning('mailto:attacker@evil.example', 'help@bank.com')).toBe(
      'It says help@bank.com but writes to attacker@evil.example.',
    )
    expect(warning('mailto:help@bank.com', 'Help@bank.com')).toBeNull()
    expect(warning('mailto:help@bank.com', 'Email us')).toBeNull()
  })

  it("doesn't take a script's file name for an address", () => {
    expect(warning('https://raw.githubusercontent.com/a/b/main/install.sh', 'install.sh')).toBeNull()
    expect(warning('https://github.com/a/b/blob/main/build.pl', 'build.pl')).toBeNull()
    expect(warning('https://github.com/a/b/blob/main/main.cc', 'main.cc')).toBeNull()
    expect(warning('https://github.com/a/b/blob/main/requirements.in', 'requirements.in')).toBeNull()
    // Endings that are mostly sites still count.
    expect(warning('https://evil.example', 'notion.so')).toBe('It says notion.so but goes to evil.example.')
  })

  it('warns about a host written as xn--… under a Latin ending', () => {
    expect(warning('https://xn--pple-43d.com/id', 'Apple')).toContain('xn--')
    expect(warning('https://xn--e1afmkfd.xn--p1ai', 'пример')).toBeNull()
  })

  it('warns when a mail link writes to more people than it shows', () => {
    expect(warning('mailto:help@bank.com?cc=a@evil.example&bcc=b@evil.example', 'help@bank.com')).toBe(
      'It also writes to a@evil.example, b@evil.example.',
    )
    expect(warning('mailto:help@bank.com?subject=Hi', 'Email us')).toBeNull()
    const check = checkLink('mailto:?to=attacker@evil.example', 'help@bank.com')
    expect(check.destination).toBe('attacker@evil.example')
    expect(check.warning).toBe('It says help@bank.com but writes to attacker@evil.example.')
  })

  it('warns that a server link connects to a server', () => {
    expect(checkLink('smb://files.example/share', 'the share')).toMatchObject({
      kind: 'app',
      warning: 'It connects your Mac to the server files.example.',
    })
    expect(warning('vscode://file/a.ts', 'open it')).toBeNull()
  })

  it("doesn't throw on a % that isn't an escape", () => {
    // Markdown leaves `%zz` as it is, and decodeURIComponent throws on it, which blanked the window.
    expect(checkLink('mailto:help%zz@bank.com', 'help@bank.com').destination).toBe('help%zz@bank.com')
    expect(checkLink('file:///tmp/100%zz.txt', 'notes').destination).toBe('/tmp/100%zz.txt')
    expect(warning('https://a%zz@evil.example', 'Google')).toContain('a%zz@')
  })

  it('gives nothing to open for blocked links', () => {
    expect(checkLink('javascript:alert(1)', 'click').kind).toBe('blocked')
  })
})

describe('rehypeCodeLinks', () => {
  const code = (value: string): Element => ({
    type: 'element',
    tagName: 'code',
    properties: {},
    children: [{ type: 'text', value }],
  })
  const el = (tagName: string, ...children: ElementContent[]): Element => ({
    type: 'element',
    tagName,
    properties: {},
    children,
  })
  const run = (...children: ElementContent[]): Root => {
    const tree: Root = { type: 'root', children: [el('p', ...children)] }
    rehypeCodeLinks()(tree)
    return tree
  }
  const link = (href: string, inner: Element): Element => ({
    type: 'element',
    tagName: 'a',
    properties: { href },
    children: [inner],
  })

  it('links inline code that is only a web address', () => {
    expect(run(code('https://pockagent.com/'))).toEqual({
      type: 'root',
      children: [el('p', link('https://pockagent.com/', code('https://pockagent.com/')))],
    })
    expect(run(code('http://localhost:5173'))).toEqual({
      type: 'root',
      children: [el('p', link('http://localhost:5173', code('http://localhost:5173')))],
    })
    expect(run(code('www.example.com/a?b=1'))).toEqual({
      type: 'root',
      children: [el('p', link('https://www.example.com/a?b=1', code('www.example.com/a?b=1')))],
    })
  })

  it('links inline code that is only a path to code', () => {
    for (const value of ['pages/index.tsx', 'src/app.ts:42', '/Users/me/app/main.rs:3:9']) {
      expect(run(code(value))).toEqual({ type: 'root', children: [el('p', link(value, code(value)))] })
    }
  })

  it('leaves other code alone', () => {
    for (const value of [
      'index.tsx',
      'react@18.3.1',
      'curl https://x.com',
      'javascript:alert(1)',
      'mailto:a@b.co',
      'https://',
      'example.com',
    ]) {
      expect(run(code(value))).toEqual({ type: 'root', children: [el('p', code(value))] })
    }
  })

  it("leaves a code block's code, and code already in a link, alone", () => {
    const block: Root = { type: 'root', children: [el('pre', code('https://a.com'))] }
    rehypeCodeLinks()(block)
    expect(block.children[0]).toEqual(el('pre', code('https://a.com')))
    const linked = run(link('https://b.com', code('https://a.com')))
    expect(linked.children[0]).toEqual(el('p', link('https://b.com', code('https://a.com'))))
  })
})

describe('remarkBareDomains', () => {
  /** The links in `markdown` after the plugin, as [text, href]. */
  const links = (markdown: string): [string, string][] => {
    const tree: MdRoot = fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] })
    remarkBareDomains()(tree)
    const found: [string, string][] = []
    const visit = (node: Nodes): void => {
      if (node.type === 'link') {
        const [only] = (node as Link).children
        found.push([only?.type === 'text' ? only.value : '?', (node as Link).url])
      } else if ('children' in node) node.children.forEach((child) => visit(child as Nodes))
    }
    visit(tree)
    return found
  }

  it('links a site named without https://, with its path', () => {
    expect(links('**PriceCharting** (pricecharting.com → PlayStation 3): lists every game.')).toEqual([
      ['pricecharting.com', 'https://pricecharting.com'],
    ])
    expect(links('**GameTDB** (gametdb.com/PS3): by title ID.')).toEqual([
      ['gametdb.com/PS3', 'https://gametdb.com/PS3'],
    ])
    expect(links('See gamesdb.launchbox-app.com, then bbc.co.uk.')).toEqual([
      ['gamesdb.launchbox-app.com', 'https://gamesdb.launchbox-app.com'],
      ['bbc.co.uk', 'https://bbc.co.uk'],
    ])
    expect(links('Try PriceCharting.com or *mobygames.com*.')).toEqual([
      ['PriceCharting.com', 'https://PriceCharting.com'],
      ['mobygames.com', 'https://mobygames.com'],
    ])
  })

  it('leaves off what ends the sentence, and a ) the path didn’t open', () => {
    expect(links('Go to github.com/liamo94/pockagent.')).toEqual([
      ['github.com/liamo94/pockagent', 'https://github.com/liamo94/pockagent'],
    ])
    expect(links('(en.wikipedia.org/wiki/Mercury_(planet)) is one.')).toEqual([
      ['en.wikipedia.org/wiki/Mercury_(planet)', 'https://en.wikipedia.org/wiki/Mercury_(planet)'],
    ])
    expect(links('It’s on example.com’s home page, and example.com: there.')).toEqual([
      ['example.com', 'https://example.com'],
      ['example.com', 'https://example.com'],
    ])
  })

  it('leaves files, names and code alone', () => {
    for (const text of [
      'Open README.md and main.rs, then setup.sh.',
      'Drag it to Safari.app or Visual Studio Code.app.',
      'Built with ASP.NET and VB.NET, Node.js and Vue.js.',
      'Version 1.5.io, e.g. this, i.e. that, U.S. only.',
      'In `example.com` and in src/example.com and ~/x.com.',
      '```\nexample.com\n```',
      'this.store and window.page and self.it',
    ]) {
      expect(links(text)).toEqual([])
    }
  })

  it('keeps a port, query and fragment', () => {
    expect(links('Run it on example.com:8080/path, or try example.com?q=1 and example.com#x.')).toEqual([
      ['example.com:8080/path', 'https://example.com:8080/path'],
      ['example.com?q=1', 'https://example.com?q=1'],
      ['example.com#x', 'https://example.com#x'],
    ])
    expect(links('Have you tried example.com?')).toEqual([['example.com', 'https://example.com']])
    expect(links('It’s at example.com: there.')).toEqual([['example.com', 'https://example.com']])
  })

  it('takes a name with accented letters whole, or not at all', () => {
    expect(links('müller.de, bücher.de, zürich.ch, españa.es, naïve.com and вики.com')).toEqual([])
    expect(links('サイトはexample.comです')).toEqual([['example.com', 'https://example.com']])
  })

  it('leaves names from code alone', () => {
    for (const text of [
      'Use java.io and std.io, or self.co and config.no.',
      'Build Dockerfile.dev, then pos.xyz and color.xyz.',
      'In System.Net, ASP.Net and Microsoft.Net.',
    ]) {
      expect(links(text)).toEqual([])
    }
    expect(links('See CNN.com and docs.self.co.')).toEqual([
      ['CNN.com', 'https://CNN.com'],
      ['docs.self.co', 'https://docs.self.co'],
    ])
  })

  it('trims a long run of ) quickly', () => {
    const started = performance.now()
    expect(links(`x.com/${')'.repeat(50_000)}`)).toEqual([['x.com/', 'https://x.com/']])
    expect(performance.now() - started).toBeLessThan(500)
  })

  it('leaves links and mail addresses as they are', () => {
    expect(links('[the site](https://x.dev/a) and https://y.com/b and www.z.org')).toEqual([
      ['the site', 'https://x.dev/a'],
      ['https://y.com/b', 'https://y.com/b'],
      ['www.z.org', 'http://www.z.org'],
    ])
    expect(links('Write to liam@example.com.')).toEqual([['liam@example.com', 'mailto:liam@example.com']])
  })

  it('opens without a warning', () => {
    expect(checkLink('https://pricecharting.com', 'pricecharting.com').warning).toBeNull()
    expect(checkLink('https://gametdb.com/PS3', 'gametdb.com/PS3').warning).toBeNull()
  })
})
