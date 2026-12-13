import { describe, expect, it } from 'vitest'
import { findPython, runCodeTool } from './run-code'

const signal = new AbortController().signal
const files = async () => [{ name: 'sales.csv', data: new TextEncoder().encode('month,total\nJan,10\nFeb,32\n') }]

describe('running code in a sandbox (9.11)', () => {
  it('runs JavaScript in QuickJS, with the chat’s files to read and nothing else', async () => {
    const tool = runCodeTool({ python: null, files })
    expect(tool.needsApproval).toBe(false)
    const run = (code: string) => tool.execute({ language: 'javascript', code }, { signal })
    expect(await run('let s = 0; for (let i = 1; i <= 100; i++) s += i; console.log("sum", s)')).toBe('sum 5050')
    expect(await run('readFile("sales.csv").split("\\n")[2]')).toBe('Feb,32')
    expect(await run('console.log(typeof fetch, typeof require, typeof process)')).toBe('undefined undefined undefined')
    expect(await run('null.x')).toMatch(/^Error:\nTypeError/)
  })

  it('stops a run that takes too long', async () => {
    const tool = runCodeTool({ python: null, timeoutMs: 300 })
    expect(await tool.execute({ language: 'javascript', code: 'while (true) {}' }, { signal })).toMatch(/stopped/)
  })

  const python = findPython()
  it.runIf(python)('runs Python in macOS’s sandbox: its files to read, no home folder, no network', async () => {
    const tool = runCodeTool({ python, files })
    const run = (code: string) => tool.execute({ language: 'python', code }, { signal })
    expect(await run('print(sum(range(101)))')).toBe('5050')
    expect(await run('import csv\nprint(sum(int(r["total"]) for r in csv.DictReader(open("sales.csv"))))')).toBe('42')
    const blocked = await run(
      [
        'import os, urllib.request',
        'for what, act in [',
        '  ("home", lambda: open(os.path.expanduser("~/.zshrc")).read()),',
        '  ("write", lambda: open("/tmp/pockagent-escape.txt", "w").write("x")),',
        '  ("net", lambda: urllib.request.urlopen("https://example.com", timeout=3)),',
        ']:',
        '  try:',
        '    act(); print(what, "ok")',
        '  except Exception as e:',
        '    print(what, "blocked")',
      ].join('\n'),
    )
    expect(blocked).toBe('home blocked\nwrite blocked\nnet blocked')
  })
})
