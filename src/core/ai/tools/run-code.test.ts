import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CODE_OUTPUT_CHARS, findPython, inWorker, runCodeTool, runJavaScript, type CodeWorker } from './run-code'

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

  it('keeps only the start of what a run prints, however much it prints (Review 4)', async () => {
    const tool = runCodeTool({ python: null, timeoutMs: 2000 })
    const said = (await tool.execute(
      { language: 'javascript', code: 'for (let i = 0; i < 20000; i++) console.log("x".repeat(1000))' },
      { signal },
    )) as string
    expect(said.length).toBeLessThan(CODE_OUTPUT_CHARS + 100)
    expect(said).toMatch(/\[Cut short: 20020000 characters\.\]$/)
  })

  it('runs JavaScript in a worker it ends on Stop, so a loop never holds the app up (Review 4)', async () => {
    const workers: (EventEmitter & { jobs: unknown[]; ended: boolean })[] = []
    const spawn = (): CodeWorker => {
      const worker = Object.assign(new EventEmitter(), { jobs: [] as unknown[], ended: false })
      workers.push(worker)
      return Object.assign(worker, {
        postMessage: (job: unknown) => worker.jobs.push(job),
        terminate: () => (worker.ended = true),
      }) as unknown as CodeWorker
    }
    const run = inWorker(spawn)
    const done = run({ code: '1 + 1', files: {}, limit: 1000 }, signal)
    expect(workers[0]!.jobs).toEqual([{ code: '1 + 1', files: {}, limit: 1000 }])
    workers[0]!.emit('message', { ran: { out: '2\n', outChars: 2, error: '', errorChars: 0 } })
    expect((await done).out).toBe('2\n')
    expect(workers[0]!.ended).toBe(true)

    const stop = new AbortController()
    const stopped = run({ code: 'while (true) {}', files: {}, limit: 30_000 }, stop.signal)
    stop.abort()
    await expect(stopped).rejects.toThrow('Stopped.')
    expect(workers[1]!.ended).toBe(true)
  })

  it('reads the chat’s files by name, and nothing that isn’t one', async () => {
    const ran = await runJavaScript({
      code: 'console.log(readFile("a.txt")); readFile("constructor")',
      files: { 'a.txt': 'hi' },
      limit: 1000,
    })
    expect(ran.out).toBe('hi\n')
    expect(ran.error).toMatch(/no file called constructor/)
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

  it.runIf(python)(
    'keeps Python from other programs, the Mac’s services, disks and temporary files (Review 4)',
    async () => {
      const other = mkdtempSync(join(tmpdir(), 'pockagent-other-'))
      writeFileSync(join(other, 'secret.txt'), 'secret')
      const tool = runCodeTool({ python, files })
      const blocked = await tool.execute(
        {
          language: 'python',
          code: [
            'import os, subprocess, ctypes, ctypes.util',
            `secret = ${JSON.stringify(join(other, 'secret.txt'))}`,
            'for what, act in [',
            '  ("echo", lambda: subprocess.run(["/bin/echo", "hi"], check=True)),',
            '  ("exec", lambda: os.execv("/usr/bin/osascript", ["osascript", "-e", "1"])),',
            '  ("volumes", lambda: os.listdir("/Volumes")),',
            '  ("tmp", lambda: open(secret).read()),',
            '  ("private-tmp", lambda: os.listdir("/private/tmp")),',
            ']:',
            '  try:',
            '    act(); print(what, "ok")',
            '  except Exception as e:',
            '    print(what, "blocked")',
            'print("scratch", open("sales.csv").read().split()[0])',
          ].join('\n'),
        },
        { signal },
      )
      rmSync(other, { recursive: true, force: true })
      expect(blocked).toBe(
        'echo blocked\nexec blocked\nvolumes blocked\ntmp blocked\nprivate-tmp blocked\nscratch month,total',
      )
    },
  )
})
