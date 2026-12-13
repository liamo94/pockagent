import { spawn } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { getQuickJS, shouldInterruptAfterDeadline } from 'quickjs-emscripten'
import { z } from 'zod'
import { defineTool, type Tool } from './tool'

/**
 * Running code in a sandbox (9.11). Models are unreliable at arithmetic and counting but good at
 * writing code, so for sums, dates and data the model writes a short program and reads what it
 * prints. It runs without asking, because it can't reach anything:
 *
 * - **JavaScript** in QuickJS, a JavaScript engine compiled to WebAssembly, inside pockagent: no
 *   network, no files, no modules, only `console.log` and `readFile` for the chat's files.
 * - **Python** with the Mac's own `python3`, under macOS's sandbox (`sandbox-exec`): no network,
 *   nothing of your home folder, writes only to its scratch folder, where the chat's files are copied.
 *
 * Both stop after `CODE_TIMEOUT_MS`, or on Stop. See docs/concepts/tools.md.
 */

/** How long a run may take. */
export const CODE_TIMEOUT_MS = 30_000
/** The most of what a run prints that the model is given. */
export const CODE_OUTPUT_CHARS = 20_000
/** The most of the chat's files copied in, all told. */
const FILES_BYTES = 20 * 1024 * 1024

export type Language = 'javascript' | 'python'

/** A file of the chat's, copied into a run's scratch folder. */
export interface CodeFile {
  name: string
  data: Uint8Array
}

/** Where Python is: Homebrew's, else the Command Line Tools' (not /usr/bin's stub, which offers to install them). */
export function findPython(): string | null {
  const known = [
    '/opt/homebrew/bin/python3',
    '/usr/local/bin/python3',
    '/Library/Developer/CommandLineTools/usr/bin/python3',
    '/Applications/Xcode.app/Contents/Developer/usr/bin/python3',
  ]
  return known.find((path) => existsSync(path)) ?? null
}

/**
 * The sandbox Python runs in: everything a program normally may, except the network, reading
 * anything under /Users but its scratch folder (and Python's own, when it lives there), and writing
 * anywhere else. Written for macOS's `sandbox-exec`, as Codex's is.
 */
export function sandboxProfile(scratch: string, readable: string[] = []): string {
  const quoted = (path: string): string => JSON.stringify(path)
  return [
    '(version 1)',
    '(allow default)',
    '(deny network*)',
    '(deny file-write* (subpath "/"))',
    `(allow file-write* (subpath ${quoted(scratch)}) (literal "/dev/null") (literal "/dev/stdout") (literal "/dev/stderr"))`,
    '(deny file-read* (subpath "/Users"))',
    `(allow file-read* (subpath ${quoted(scratch)})${readable.map((p) => ` (subpath ${quoted(p)})`).join('')})`,
  ].join('\n')
}

/** What a run printed, cut short past CODE_OUTPUT_CHARS, with its error after. */
function report(out: string, error: string): string {
  const cut = (text: string): string =>
    text.length > CODE_OUTPUT_CHARS
      ? `${text.slice(0, CODE_OUTPUT_CHARS)}\n[Cut short: ${text.length} characters.]`
      : text
  const parts = [out.trim() ? cut(out.trimEnd()) : '', error.trim() ? `Error:\n${cut(error.trimEnd())}` : '']
  return parts.filter(Boolean).join('\n\n') || 'It ran, and printed nothing. Print what you need to see.'
}

/** Copies the chat's files into the scratch folder, by their own names, up to FILES_BYTES. */
async function copyFiles(scratch: string, files: CodeFile[]): Promise<void> {
  let total = 0
  for (const file of files) {
    total += file.data.byteLength
    if (total > FILES_BYTES) break
    await writeFile(join(scratch, basename(file.name) || 'file'), file.data)
  }
}

/** Runs `main.py` with Python in the sandbox, in `scratch`. Resolves to what it printed and any error. */
function runPython(
  python: string,
  scratch: string,
  signal: AbortSignal,
  limit: number,
): Promise<{ out: string; error: string }> {
  return new Promise((done, fail) => {
    // Python may live under /Users (pyenv), so its own folder stays readable.
    const home = realpathSync(join(python, '..', '..'))
    const child = spawn('/usr/bin/sandbox-exec', ['-p', sandboxProfile(scratch, [home]), python, '-I', 'main.py'], {
      cwd: scratch,
      env: {
        PATH: '/usr/bin:/bin',
        HOME: scratch,
        TMPDIR: scratch,
        MPLCONFIGDIR: scratch,
        PYTHONDONTWRITEBYTECODE: '1',
      },
      signal,
      timeout: limit,
    })
    let out = ''
    let error = ''
    child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()))
    child.stderr.on('data', (chunk: Buffer) => (error += chunk.toString()))
    child.on('error', (e) => (signal.aborted ? fail(e) : done({ out, error: `${error}\n${e.message}` })))
    child.on('close', (code, killed) => {
      if (signal.aborted) return fail(new Error('Stopped.'))
      if (killed === 'SIGTERM' && code === null)
        error += `\nIt took more than ${limit / 1000} seconds, so it was stopped.`
      done({ out, error })
    })
    child.stdin.end()
  })
}

/** Runs JavaScript in QuickJS. `readFile(name)` gives a scratch file's text. */
async function runJavaScript(
  code: string,
  scratch: string,
  signal: AbortSignal,
  limit: number,
): Promise<{ out: string; error: string }> {
  const QuickJS = await getQuickJS()
  const runtime = QuickJS.newRuntime()
  runtime.setMemoryLimit(128 * 1024 * 1024)
  const deadline = Date.now() + limit
  const pastDeadline = shouldInterruptAfterDeadline(deadline)
  runtime.setInterruptHandler((rt) => signal.aborted || pastDeadline(rt))
  const vm = runtime.newContext()
  let out = ''
  try {
    const log = vm.newFunction('log', (...args) => {
      out += `${args.map((a) => (vm.typeof(a) === 'string' ? vm.getString(a) : JSON.stringify(vm.dump(a)))).join(' ')}\n`
    })
    const console = vm.newObject()
    for (const name of ['log', 'info', 'warn', 'error']) vm.setProp(console, name, log)
    vm.setProp(vm.global, 'console', console)
    console.dispose()
    log.dispose()
    // The chat's files: read up front, since the engine can't wait on the disk.
    const texts = new Map<string, string>()
    for (const name of await readdir(scratch)) {
      if (name !== 'main.py') texts.set(name, await readFile(join(scratch, name), 'utf8'))
    }
    const read = vm.newFunction('readFile', (nameHandle) => {
      const name = vm.getString(nameHandle)
      const text = texts.get(name)
      if (text === undefined) return { error: vm.newError(`There's no file called ${name}.`) }
      return vm.newString(text)
    })
    vm.setProp(vm.global, 'readFile', read)
    read.dispose()
    const result = vm.evalCode(code, 'main.js')
    if (result.error) {
      const error = vm.dump(result.error) as { name?: string; message?: string } | string
      result.error.dispose()
      if (signal.aborted) throw new Error('Stopped.')
      const text = typeof error === 'string' ? error : `${error.name ?? 'Error'}: ${error.message ?? ''}`
      const timedOut = Date.now() > deadline ? `\nIt took more than ${limit / 1000} seconds, so it was stopped.` : ''
      return { out, error: text + timedOut }
    }
    const value = vm.dump(result.value)
    result.value.dispose()
    // The last expression's value, when it has one and nothing was printed, as a console would.
    if (!out.trim() && value !== undefined) out = `${typeof value === 'string' ? value : JSON.stringify(value)}\n`
    return { out, error: '' }
  } finally {
    vm.dispose()
    runtime.dispose()
  }
}

export function runCodeTool(deps: {
  /** Python's path, or null when there's none: then it takes JavaScript only. */
  python: string | null
  /** The chat's attached files, copied into each run's scratch folder. */
  files?: () => Promise<CodeFile[]>
  /** How long a run may take: CODE_TIMEOUT_MS, shorter in tests. */
  timeoutMs?: number
}): Tool {
  const limit = deps.timeoutMs ?? CODE_TIMEOUT_MS
  const languages: [Language, ...Language[]] = deps.python ? ['python', 'javascript'] : ['javascript']
  return defineTool({
    name: 'run_code',
    description:
      `Runs a short ${deps.python ? 'Python or JavaScript' : 'JavaScript'} program in a sandbox and returns what it prints. ` +
      'Use it for arithmetic, counting, dates and working through data, where an exact answer matters: print the ' +
      `results you need. It has no network and none of the user's files, except copies of the files attached to this ` +
      `chat${deps.python ? ' (in the current folder, for Python;' : ' ('}readFile(name) in JavaScript). ` +
      `Only the standard library; it stops after ${CODE_TIMEOUT_MS / 1000} seconds.`,
    inputSchema: z.object({
      language: z.enum(languages).describe('Which language the code is in.'),
      code: z.string().describe('The whole program.'),
    }),
    // It can't reach anything, so it doesn't ask (Liam's choice).
    needsApproval: false,
    describe: ({ language }: { language: Language }) => `Run ${language === 'python' ? 'Python' : 'JavaScript'}`,
    execute: async ({ language, code }: { language: Language; code: string }, { signal }) => {
      if (language === 'python' && !deps.python) throw new Error('Python isn’t installed on this Mac: use JavaScript.')
      const scratch = realpathSync(await mkdtemp(join(tmpdir(), 'pockagent-code-')))
      try {
        await copyFiles(scratch, (await deps.files?.()) ?? [])
        if (language === 'python') {
          await writeFile(join(scratch, 'main.py'), code)
          const { out, error } = await runPython(deps.python!, scratch, signal, limit)
          return report(out, error)
        }
        const { out, error } = await runJavaScript(code, scratch, signal, limit)
        return report(out, error)
      } finally {
        await rm(scratch, { recursive: true, force: true })
      }
    },
  })
}
