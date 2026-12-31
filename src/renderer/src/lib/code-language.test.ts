import type { Element, Root } from 'hast'
import { describe, expect, it } from 'vitest'
import { previewKind } from '@shared/html-preview'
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

// From the review of #627: one case for each finding.
describe('guessLanguage, after review', () => {
  it('calls css only what looks like CSS', () => {
    // Scored css 6, Python 5.
    expect(
      guessLanguage(
        'from pathlib import Path\n\nfor p in Path(".").glob("*.md"):\n    print(p.name, p.stat().st_size)',
      ),
    ).toBeUndefined()
    expect(guessLanguage('body {\n  margin: 0;\n  font-family: system-ui, sans-serif;\n}')).toBe('css')
  })

  it('reads JSON Lines as json', () => {
    expect(guessLanguage('{"id": 1, "event": "open"}\n{"id": 2, "event": "close"}')).toBe('json')
    expect(guessLanguage('{"id": 1}\nnot json')).not.toBe('json')
    expect(guessLanguage('# just a comment')).toBeUndefined()
  })

  it("doesn't read a sentence starting with a command word as shell", () => {
    expect(guessLanguage('make sure you restart the server')).toBeUndefined()
    expect(guessLanguage('find the line that throws and add a log')).toBeUndefined()
    expect(guessLanguage('open the settings and turn it off')).toBeUndefined()
    expect(guessLanguage('test it again tomorrow')).toBeUndefined()
    // With something shell-like on the line, they're commands.
    expect(guessLanguage('make -j8')).toBe('bash')
    expect(guessLanguage('find . -name "*.ts"')).toBe('bash')
    expect(guessLanguage('open /Applications/pockagent.app')).toBe('bash')
    expect(guessLanguage('code .')).toBe('bash')
  })

  it('makes no guess for a Dockerfile', () => {
    // highlight.js scored it as SQL.
    const dockerfile =
      'FROM node:22-alpine\nWORKDIR /app\nCOPY package.json pnpm-lock.yaml ./\nRUN pnpm install --frozen-lockfile\n' +
      'COPY . .\nCMD ["node", "dist/index.js"]'
    expect(guessLanguage(dockerfile)).toBeUndefined()
  })

  it('knows more commands, and NAME=value before one', () => {
    for (const line of [
      'set -euo pipefail',
      'printf "%s\\n" hi',
      'jq .name package.json',
      'code src/main.ts',
      'sqlite3 chats.db',
      'psql -U me',
      'pytest -q',
      'tsx script.ts',
      'gcc -o hello hello.c',
      'clang hello.c',
      'java -jar app.jar',
      'xattr -d com.apple.quarantine pockagent.app',
      'codesign -dv pockagent.app',
      'security find-generic-password -s pockagent',
      'pbcopy < notes.txt',
      'mise use node@22',
      'ollama run llama3',
      'tmux new -s work',
      'systemctl restart nginx',
      'NODE_ENV=production node server.js',
      'debug=1 pnpm dev',
    ])
      expect(guessLanguage(line), line).toBe('bash')
    expect(guessLanguage('NODE_ENV=production\npnpm build')).toBe('bash')
  })

  it('calls JavaScript or TypeScript with JSX in it jsx or tsx', () => {
    const tsx =
      'export function Greeting({ name }: { name: string }) {\n  const [count, setCount] = useState(0)\n  return (\n' +
      '    <button onClick={() => setCount(count + 1)}>\n      Hello {name}, {count}\n    </button>\n  )\n}'
    expect(guessLanguage(tsx)).toBe('tsx')
    expect(guessLanguage('function App() {\n  return <div className="app"><h1>Hi</h1></div>\n}')).toBe('jsx')
  })

  it('names a whole SVG picture svg, so it gets its preview', () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">\n' +
      '  <circle cx="12" cy="12" r="10" fill="red" />\n</svg>'
    expect(guessLanguage(svg)).toBe('svg')
    expect(previewKind(guessLanguage(svg), svg)).toBe('svg')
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
