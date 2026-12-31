import type { Element, Root } from 'hast'
import { describe, expect, it } from 'vitest'
import { guessLanguage, rehypeGuessLanguage } from './code-language'

describe('guessLanguage', () => {
  it('reads shell commands as shell, never css', () => {
    // Haiku's reply that came out labelled css (ROADMAP, 27 December 2026).
    expect(guessLanguage('git reset --soft HEAD~1\n')).toBe('bash')
    expect(guessLanguage('pnpm test')).toBe('bash')
    expect(guessLanguage('npm install --save-dev vitest')).toBe('bash')
    expect(guessLanguage('brew install ripgrep')).toBe('bash')
    expect(guessLanguage('cd ~/Documents/dev && ls -la')).toBe('bash')
    expect(guessLanguage('$ sudo NODE_ENV=production node server.js')).toBe('bash')
    expect(guessLanguage('git checkout -b feature\ngit add .\ngit commit -m "wip"')).toBe('bash')
    expect(guessLanguage('# start fresh\nrm -rf node_modules \\\n  dist\npnpm install')).toBe('bash')
  })

  it('reads JSON as json', () => {
    expect(guessLanguage('{\n  "name": "pockagent",\n  "version": "0.9.6"\n}')).toBe('json')
    expect(guessLanguage('[{ "id": 1 }, { "id": 2 }]')).toBe('json')
  })

  it('names code it is sure of', () => {
    expect(guessLanguage('def greet(name):\n    return f"Hello, {name}"\n')).toBe('python')
    expect(
      guessLanguage(
        'const total = items.reduce((sum, item) => sum + item.price, 0)\n' +
          'export function add(a: number, b: number): number {\n  return a + b\n}',
      ),
    ).toBe('typescript')
    expect(guessLanguage('.button {\n  color: red;\n  padding: 4px 8px;\n}')).toBe('css')
    expect(guessLanguage('<div class="card">\n  <h1>Hello</h1>\n  <p>World</p>\n</div>')).toBe('xml')
    expect(
      guessLanguage("SELECT name, count(*) FROM users\nWHERE created_at > now() - interval '1 day'\nGROUP BY name;"),
    ).toBe('sql')
    expect(guessLanguage('package main\n\nimport "fmt"\n\nfunc main() {\n\tfmt.Println("hi")\n}')).toBe('go')
    expect(guessLanguage('#!/bin/bash\nfor f in *.txt; do\n  echo "$f"\ndone')).toBe('bash')
  })

  it('leaves prose and output plain', () => {
    expect(guessLanguage('This is just a sentence that someone put inside a code block for no reason.')).toBeUndefined()
    expect(guessLanguage('Dear Sam,\nThanks for the help yesterday.\nBest, Alex')).toBeUndefined()
    expect(
      guessLanguage(
        'The quick brown fox jumps over the lazy dog. Then it goes home, has some dinner and\n' +
          'reads a book about the history of the Roman empire until it falls asleep in its chair.',
      ),
    ).toBeUndefined()
    expect(guessLanguage('src/\n├── main/\n│   └── index.ts\n└── renderer/\n    └── App.tsx')).toBeUndefined()
    expect(
      guessLanguage(
        "Error: Cannot find module 'foo'\n" +
          '    at Module._resolveFilename (node:internal/modules/cjs/loader:1145:15)\n' +
          '    at Module._load (node:internal/modules/cjs/loader:986:27)',
      ),
    ).toBeUndefined()
    expect(guessLanguage('Make sure to restart the app afterwards.')).toBeUndefined()
    expect(guessLanguage('')).toBeUndefined()
  })

  it('leaves code plain when another language scores as high', () => {
    // Shorter SQL scores the same as Visual Basic, whose keywords include Select, From and Where.
    expect(guessLanguage('SELECT name, count(*) FROM users\nWHERE created_at > now()\nGROUP BY name;')).toBeUndefined()
    expect(guessLanguage('const x = 1')).toBeUndefined()
  })
})

describe('rehypeGuessLanguage', () => {
  const block = (className: string[], text: string): { tree: Root; code: Element } => {
    const code: Element = {
      type: 'element',
      tagName: 'code',
      properties: { className },
      children: [{ type: 'text', value: text }],
    }
    return {
      tree: { type: 'root', children: [{ type: 'element', tagName: 'pre', properties: {}, children: [code] }] },
      code,
    }
  }

  it('adds the guess to a block that names no language', () => {
    const { tree, code } = block([], 'git reset --soft HEAD~1\n')
    rehypeGuessLanguage()(tree)
    expect(code.properties.className).toEqual(['language-bash'])
  })

  it('leaves a block that names its language, or one it is unsure of, alone', () => {
    const named = block(['language-css'], 'git reset --soft HEAD~1\n')
    rehypeGuessLanguage()(named.tree)
    expect(named.code.properties.className).toEqual(['language-css'])
    const prose = block([], 'Just a note to myself.')
    rehypeGuessLanguage()(prose.tree)
    expect(prose.code.properties.className).toEqual([])
  })

  it('leaves inline code alone', () => {
    const code: Element = {
      type: 'element',
      tagName: 'code',
      properties: {},
      children: [{ type: 'text', value: 'pnpm test' }],
    }
    rehypeGuessLanguage()({
      type: 'root',
      children: [{ type: 'element', tagName: 'p', properties: {}, children: [code] }],
    })
    expect(code.properties.className).toBeUndefined()
  })
})
