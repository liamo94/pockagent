import { execFile, spawn } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import releaseSync from '@jitl/quickjs-wasmfile-release-sync'
import { newQuickJSWASMModuleFromVariant, shouldInterruptAfterDeadline } from 'quickjs-emscripten-core'
import { z } from 'zod'
import { defineTool, type Tool } from './tool'

/**
 * Running code in a sandbox (9.11). Models are unreliable at arithmetic and counting but good at
 * writing code, so for sums, dates and data the model writes a short program and reads what it
 * prints. It runs without asking, because it can't reach anything:
 *
 * - **JavaScript** in QuickJS, a JavaScript engine compiled to WebAssembly, in a worker thread of
 *   pockagent's (code-worker.ts), so a loop can't hold the app up: no network, no files, no modules,
 *   only `console.log` and `readFile` for the chat's files.
 * - **Python** with the Mac's own `python3`, under macOS's sandbox (`sandbox-exec`): no network, no
 *   other programs, no talking to the Mac's services (the clipboard, other apps), nothing of your
 *   home folder, disks or temporary files, and writes only to its scratch folder, where the chat's
 *   files are copied.
 *
 * Both stop after `CODE_TIMEOUT_MS`, or on Stop. See docs/concepts/tools.md.
 */

/** How long a run may take. */
export const CODE_TIMEOUT_MS = 30_000
/** The most of what a run prints that the model is given. */
export const CODE_OUTPUT_CHARS = 20_000
/** The most of the chat's files copied in, all told. */
const FILES_BYTES = 20 * 1024 * 1024
/** The most memory a Python run may use, checked as it runs (QuickJS has its own 128 MB). */
export const CODE_MEMORY_BYTES = 1024 * 1024 * 1024
/** How much of what a run prints is kept while it runs; the rest is only counted. */
const KEPT_CHARS = CODE_OUTPUT_CHARS + 1000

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
 * The sandbox Python runs in: everything a program normally may, except the network, starting other
 * programs (only Python's own, which may start itself again), asking the Mac's services for anything
 * (`mach-lookup`: the clipboard, opening links, Spotlight, other apps), reading under /Users, /Volumes
 * or the temporary folders but its scratch folder and Python's own, and writing anywhere else.
 * Written for macOS's `sandbox-exec`, as Codex's is. The last rule that matches wins.
 */
export function sandboxProfile(scratch: string, readable: string[] = [], runs: string[] = []): string {
  const quoted = (path: string): string => JSON.stringify(path)
  const subpaths = (paths: string[]): string => paths.map((p) => ` (subpath ${quoted(p)})`).join('')
  return [
    '(version 1)',
    '(allow default)',
    '(deny network*)',
    '(deny process-fork)',
    '(deny process-exec)',
    ...(runs.length ? [`(allow process-exec${subpaths(runs)})`] : []),
    '(deny mach-lookup)',
    '(deny appleevent-send)',
    '(deny file-write* (subpath "/"))',
    `(allow file-write* (subpath ${quoted(scratch)}) (literal "/dev/null") (literal "/dev/stdout") (literal "/dev/stderr"))`,
    '(deny file-read* (subpath "/Users") (subpath "/Volumes") (subpath "/private/tmp") (subpath "/private/var/folders"))',
    `(allow file-read* (subpath ${quoted(scratch)})${subpaths(readable)})`,
  ].join('\n')
}

/**
 * Where Python's own files are, for the sandbox: the folder above its `bin` (Homebrew's prefix, the
 * Command Line Tools' `usr`) to read, and its framework, which it runs itself from, to run.
 */
export function pythonPlaces(python: string): { readable: string; runs: string } {
  const real = realpathSync(python)
  const framework = /^(.*?\.framework)\//.exec(real)?.[1]
  return { readable: realpathSync(join(python, '..', '..')), runs: framework ?? dirname(real) }
}

/** What a run prints, kept up to KEPT_CHARS and counted past them, so a loop printing forever can't fill memory. */
class Printed {
  text = ''
  total = 0
  /** A line after what's there: how a run ended. */
  note(line: string): void {
    this.add(this.text.trim() ? `\n${line}` : line)
  }
  add(chunk: string): void {
    this.total += chunk.length
    if (this.text.length < KEPT_CHARS) this.text += chunk.slice(0, KEPT_CHARS - this.text.length)
  }
}

/** What a run printed, and its error, each with how much it printed in all. */
export interface Ran {
  out: string
  outChars: number
  error: string
  errorChars: number
}

/** What a run printed, cut short past CODE_OUTPUT_CHARS, with its error after. */
function report({ out, outChars, error, errorChars }: Ran): string {
  const cut = (text: string, total: number): string =>
    total > CODE_OUTPUT_CHARS || text.length > CODE_OUTPUT_CHARS
      ? `${text.slice(0, CODE_OUTPUT_CHARS)}\n[Cut short: ${Math.max(total, text.length)} characters.]`
      : text
  const parts = [
    out.trim() ? cut(out.trimEnd(), outChars) : '',
    error.trim() ? `Error:\n${cut(error.trimEnd(), errorChars)}` : '',
  ]
  return parts.filter(Boolean).join('\n\n') || 'It ran, and printed nothing. Print what you need to see.'
}

/** The chat's files, up to FILES_BYTES in all. */
function upTo(files: CodeFile[]): CodeFile[] {
  let total = 0
  return files.filter((file) => (total += file.data.byteLength) <= FILES_BYTES)
}

/** Copies the chat's files into the scratch folder, by their own names. */
async function copyFiles(scratch: string, files: CodeFile[]): Promise<void> {
  for (const file of files) await writeFile(join(scratch, basename(file.name) || 'file'), file.data)
}

/** How much memory process `pid` is using, in bytes; 0 once it's gone. */
const memoryOf = (pid: number): Promise<number> =>
  new Promise((done) =>
    execFile('/bin/ps', ['-o', 'rss=', '-p', String(pid)], (error, stdout) =>
      done(error ? 0 : Number(stdout.trim()) * 1024 || 0),
    ),
  )

/** Runs `main.py` with Python in the sandbox, in `scratch`. Resolves to what it printed and any error. */
function runPython(python: string, scratch: string, signal: AbortSignal, limit: number): Promise<Ran> {
  return new Promise((done, fail) => {
    const { readable, runs } = pythonPlaces(python)
    const profile = sandboxProfile(scratch, [readable], [runs])
    const child = spawn('/usr/bin/sandbox-exec', ['-p', profile, python, '-I', 'main.py'], {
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
    const out = new Printed()
    const error = new Printed()
    let tooBig = false
    // macOS won't cap a process's memory, so it's looked at as it runs.
    const watch = setInterval(() => {
      if (child.pid === undefined) return
      void memoryOf(child.pid).then((bytes) => {
        if (bytes <= CODE_MEMORY_BYTES || child.exitCode !== null) return
        tooBig = true
        child.kill('SIGKILL')
      })
    }, 250)
    child.stdout.on('data', (chunk: Buffer) => out.add(chunk.toString()))
    child.stderr.on('data', (chunk: Buffer) => error.add(chunk.toString()))
    const ran = (): Ran => ({ out: out.text, outChars: out.total, error: error.text, errorChars: error.total })
    child.on('error', (e) => {
      clearInterval(watch)
      if (signal.aborted) return fail(e)
      error.note(e.message)
      done(ran())
    })
    child.on('close', (code, killed) => {
      clearInterval(watch)
      if (signal.aborted) return fail(new Error('Stopped.'))
      if (tooBig) error.note(`It used more than ${CODE_MEMORY_BYTES / 1024 ** 3} GB of memory, so it was stopped.`)
      else if (killed === 'SIGTERM' && code === null)
        error.note(`It took more than ${limit / 1000} seconds, so it was stopped.`)
      done(ran())
    })
    child.stdin.end()
  })
}

/** A JavaScript run: the program, the chat's files by name as text, and how long it may take. */
export interface JavaScriptJob {
  code: string
  files: Record<string, string>
  limit: number
}

/** Runs a JavaScript job: in a worker thread in the app (`inWorker`), here in tests. */
export type RunJavaScript = (job: JavaScriptJob, signal: AbortSignal) => Promise<Ran>

/**
 * QuickJS built as a separate .wasm file, synchronous, without debug checks: the one variant we run.
 * `quickjs-emscripten` would bring all four of its builds into the app, 5 MB of them unused (13.14).
 */
const quickJS = () => newQuickJSWASMModuleFromVariant(releaseSync)

/**
 * Runs JavaScript in QuickJS. `readFile(name)` gives one of the chat's files as text. It runs to the
 * end without letting go, so the app runs it in a worker thread (code-worker.ts); `signal` is only
 * seen here when it ran in the same thread.
 */
export async function runJavaScript(
  { code, files, limit }: JavaScriptJob,
  signal: AbortSignal = new AbortController().signal,
): Promise<Ran> {
  const QuickJS = await quickJS()
  const runtime = QuickJS.newRuntime()
  runtime.setMemoryLimit(128 * 1024 * 1024)
  const deadline = Date.now() + limit
  const pastDeadline = shouldInterruptAfterDeadline(deadline)
  runtime.setInterruptHandler((rt) => signal.aborted || pastDeadline(rt))
  const vm = runtime.newContext()
  const out = new Printed()
  const ran = (error: string): Ran => ({ out: out.text, outChars: out.total, error, errorChars: error.length })
  try {
    const log = vm.newFunction('log', (...args) => {
      out.add(
        `${args.map((a) => (vm.typeof(a) === 'string' ? vm.getString(a) : JSON.stringify(vm.dump(a)))).join(' ')}\n`,
      )
    })
    const console = vm.newObject()
    for (const name of ['log', 'info', 'warn', 'error']) vm.setProp(console, name, log)
    vm.setProp(vm.global, 'console', console)
    console.dispose()
    log.dispose()
    const read = vm.newFunction('readFile', (nameHandle) => {
      const name = vm.getString(nameHandle)
      const text = Object.hasOwn(files, name) ? files[name] : undefined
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
      return ran(text + timedOut)
    }
    const value = vm.dump(result.value)
    result.value.dispose()
    // The last expression's value, when it has one and nothing was printed, as a console would.
    if (!out.total && value !== undefined) out.add(`${typeof value === 'string' ? value : JSON.stringify(value)}\n`)
    return ran('')
  } finally {
    vm.dispose()
    runtime.dispose()
  }
}

/** What `inWorker` needs of a worker thread: node:worker_threads' Worker, or a fake in tests. */
export interface CodeWorker {
  postMessage(job: JavaScriptJob): void
  on(event: 'message', listener: (message: { ran?: Ran; error?: string }) => void): void
  on(event: 'error' | 'exit', listener: (error?: unknown) => void): void
  terminate(): unknown
}

/**
 * Runs each JavaScript job in a worker thread of its own (code-worker.ts), so a long loop doesn't
 * hold up the app's main process, and Stop ends it at once: the worker is ended, whatever it's doing.
 */
export function inWorker(spawnWorker: () => CodeWorker): RunJavaScript {
  return (job, signal) =>
    new Promise((done, fail) => {
      if (signal.aborted) return fail(new Error('Stopped.'))
      const worker = spawnWorker()
      let settled = false
      const settle = (finish: () => void): void => {
        if (settled) return
        settled = true
        clearTimeout(backstop)
        signal.removeEventListener('abort', stop)
        void worker.terminate()
        finish()
      }
      const stop = (): void => settle(() => fail(new Error('Stopped.')))
      // QuickJS stops itself at the limit; this is in case it can't (stuck in one long call).
      const backstop = setTimeout(
        () =>
          settle(() =>
            done({
              out: '',
              outChars: 0,
              error: `It took more than ${job.limit / 1000} seconds, so it was stopped.`,
              errorChars: 0,
            }),
          ),
        job.limit + 5_000,
      )
      signal.addEventListener('abort', stop, { once: true })
      worker.on('message', (message) =>
        settle(() => (message.ran ? done(message.ran) : fail(new Error(message.error ?? 'The run failed.')))),
      )
      worker.on('error', (error) => settle(() => fail(error instanceof Error ? error : new Error(String(error)))))
      worker.on('exit', () => settle(() => fail(new Error('The run ended without saying anything.'))))
      worker.postMessage(job)
    })
}

/** The chat's files as text for JavaScript, by name. */
const textsOf = (files: CodeFile[]): Record<string, string> =>
  Object.fromEntries(files.map((file) => [basename(file.name) || 'file', new TextDecoder().decode(file.data)]))

export function runCodeTool(deps: {
  /** Python's path, or null when there's none: then it takes JavaScript only. */
  python: string | null
  /** The chat's attached files, copied into each run's scratch folder. */
  files?: () => Promise<CodeFile[]>
  /** How long a run may take: CODE_TIMEOUT_MS, shorter in tests. */
  timeoutMs?: number
  /** Where JavaScript runs: a worker thread in the app (`inWorker`), this thread by default. */
  javascript?: RunJavaScript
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
      `Only the standard library, no other programs; it stops after ${CODE_TIMEOUT_MS / 1000} seconds.`,
    inputSchema: z.object({
      language: z.enum(languages).describe('Which language the code is in.'),
      code: z.string().describe('The whole program.'),
    }),
    // It can't reach anything, so it doesn't ask (Liam's choice).
    needsApproval: false,
    describe: ({ language }: { language: Language }) => `Run ${language === 'python' ? 'Python' : 'JavaScript'}`,
    execute: async ({ language, code }: { language: Language; code: string }, { signal }) => {
      if (language === 'python' && !deps.python) throw new Error('Python isn’t installed on this Mac: use JavaScript.')
      const files = upTo((await deps.files?.()) ?? [])
      if (language === 'javascript') {
        const run = deps.javascript ?? runJavaScript
        return report(await run({ code, files: textsOf(files), limit }, signal))
      }
      const scratch = realpathSync(await mkdtemp(join(tmpdir(), 'pockagent-code-')))
      try {
        await copyFiles(scratch, files)
        await writeFile(join(scratch, 'main.py'), code)
        return report(await runPython(deps.python!, scratch, signal, limit))
      } finally {
        await rm(scratch, { recursive: true, force: true })
      }
    },
  })
}
