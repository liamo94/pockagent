import { describe, expect, it } from 'vitest'
import { codeLinkIn, codeLinkPlace, parseCodeLink } from './code-links'

describe('parseCodeLink', () => {
  it.each([
    ['src/app.ts:42', { path: 'src/app.ts', line: 42, column: null }],
    ['src/app.ts:42:7', { path: 'src/app.ts', line: 42, column: 7 }],
    ['src/app.ts:42-50', { path: 'src/app.ts', line: 42, column: null }],
    ['src/app.ts', { path: 'src/app.ts', line: null, column: null }],
    ['app.ts:42', { path: 'app.ts', line: 42, column: null }],
    ['README.md', { path: 'README.md', line: null, column: null }],
    ['/Users/me/app/src/app.ts:42', { path: '/Users/me/app/src/app.ts', line: 42, column: null }],
    ['/Users/me/app/src/app.ts#L42', { path: '/Users/me/app/src/app.ts', line: 42, column: null }],
    ['src/app.ts#L42C3-L50', { path: 'src/app.ts', line: 42, column: 3 }],
    ['docs/GUIDE.md#setup', { path: 'docs/GUIDE.md', line: null, column: null }],
    ['~/notes/todo.md:3', { path: '~/notes/todo.md', line: 3, column: null }],
    ['./run.sh', { path: './run.sh', line: null, column: null }],
    ['Makefile:12', { path: 'Makefile', line: 12, column: null }],
    ['.env', { path: '.env', line: null, column: null }],
    ['app/[id]/page.tsx:3', { path: 'app/[id]/page.tsx', line: 3, column: null }],
    ['src/My%20File.ts:2', { path: 'src/My File.ts', line: 2, column: null }],
    ['file:///Users/me/app.ts', { path: '/Users/me/app.ts', line: null, column: null }],
    ['file:///Users/me/app.ts#L9', { path: '/Users/me/app.ts', line: 9, column: null }],
    ['file:///Users/me/app.ts:9:2', { path: '/Users/me/app.ts', line: 9, column: 2 }],
    ['file://localhost/Users/me/My%20App.ts', { path: '/Users/me/My App.ts', line: null, column: null }],
  ])('reads %s', (href, link) => {
    expect(parseCodeLink(href)).toEqual(link)
  })

  it.each([
    'https://example.com/app.ts',
    'mailto:me@example.com',
    'vscode://file/Users/me/app.ts:4',
    'slack:open',
    '#fn-1',
    '',
    'word',
    'example.com:8080',
    'localhost:3000',
    'file://server/share/app.ts',
    '127.0.0.1:8080',
    'db.internal:5432',
    'npmjs.com/package/zod',
    'docs.example.com/page.html',
    '/docs/getting-started',
    'src/',
    'example.com',
    'tel:123',
    'file:///',
    '//example.com/x.js',
  ])('leaves %s alone', (href) => {
    expect(parseCodeLink(href)).toBeNull()
  })
})

describe('codeLinkIn', () => {
  it.each([
    ['src/app.ts:42', { path: 'src/app.ts', line: 42, column: null }],
    ['src/app.ts', { path: 'src/app.ts', line: null, column: null }],
    ['app.ts:42', { path: 'app.ts', line: 42, column: null }],
    ['/Users/me/app/main.rs:10:4', { path: '/Users/me/app/main.rs', line: 10, column: 4 }],
    ['src/core/.env', { path: 'src/core/.env', line: null, column: null }],
  ])('links %s', (text, link) => {
    expect(codeLinkIn(text)).toEqual(link)
  })

  it.each([
    'app.ts',
    'react@18.3.1',
    'localhost:3000',
    '@types/node',
    'react-dom/client',
    'npm run build',
    'https://example.com/a.js',
    'docs.example.com/page.html',
    'example.com:443',
    '127.0.0.1:8080',
    '0.0.0.0:3000',
    '192.168.1.10:22',
    'db.internal:5432',
    'a/b/',
    'x = 1',
  ])('leaves %s as code', (text) => {
    expect(codeLinkIn(text)).toBeNull()
  })
})

describe('codeLinkPlace', () => {
  it('says the file, line and column', () => {
    expect(codeLinkPlace({ path: 'src/app.ts', line: 4, column: 2 })).toBe('src/app.ts, line 4, column 2')
    expect(codeLinkPlace({ path: 'src/app.ts', line: 4, column: null })).toBe('src/app.ts, line 4')
    expect(codeLinkPlace({ path: 'src/app.ts', line: null, column: null })).toBe('src/app.ts')
  })
})
