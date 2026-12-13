import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DOCUMENT_FORMATS, documentType, type ExportApp } from '@shared/documents'

/**
 * Documents only macOS can read (8.11): `.doc` and RTF through `textutil`, macOS's own converter;
 * old Excel and PowerPoint files and Pages, Numbers and Keynote through the text Spotlight's
 * importers find in them, for its search; and, when you ask, any of those opened in Pages, Numbers
 * or Keynote and exported as Office's own format, so tables, slides and pictures come through.
 * See docs/concepts/context.md.
 */

/** Runs a program, with `input` on stdin, and resolves to what it printed (stdout and stderr). Swapped out in tests. */
export type RunProgram = (
  file: string,
  args: string[],
  options?: { input?: Uint8Array; timeout?: number },
) => Promise<string>

export const runProgram: RunProgram = (file, args, { input, timeout = 60_000 } = {}) =>
  new Promise((resolve, reject) => {
    const child = execFile(file, args, { maxBuffer: 512 * 1024 * 1024, timeout }, (error, stdout, stderr) => {
      if (error) reject(Object.assign(error, { stderr: String(stderr) }))
      else resolve(`${stdout}${stderr}`)
    })
    child.stdin?.on('error', () => {})
    child.stdin?.end(input ? Buffer.from(input) : undefined)
  })

export interface MacDocuments {
  /** A `.doc` or RTF file as HTML, which keeps its tables, by textutil, on stdin. */
  textutil(data: Uint8Array, name: string): Promise<string>
  /** The text Spotlight finds in a file, '' when it finds none. */
  spotlight(data: Uint8Array, name: string): Promise<string>
  /** The file opened in `app` and exported as Office's own format: "Report.docx" and its bytes. */
  exportWith(app: ExportApp, data: Uint8Array, name: string): Promise<{ name: string; data: Uint8Array }>
}

/** A file name safe to write in a temporary folder: no folders, and its extension kept for the importer. */
const fileName = (name: string): string => name.replace(/[/:\0]/g, '-').replace(/^\.+/, '') || 'document'

/** Runs `work` with a private temporary folder that's gone afterwards, whatever happens. */
async function inTemporaryFolder<T>(work: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), 'pockagent-'))
  try {
    return await work(dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** How each app's AppleScript names Office's formats, for `export … as`. */
const EXPORT_AS = { word: 'Microsoft Word', excel: 'Microsoft Excel', powerpoint: 'Microsoft PowerPoint' }

export function macDocuments(run: RunProgram = runProgram): MacDocuments {
  return {
    textutil: (data, name) => {
      const format = /\.rtf$/i.test(name) ? 'rtf' : 'doc'
      return run('/usr/bin/textutil', ['-stdin', '-format', format, '-convert', 'html', '-stdout'], { input: data })
    },
    // Spotlight reads only files, so it's written to a private temporary folder for a moment.
    spotlight: (data, name) =>
      inTemporaryFolder(async (dir) => {
        const path = join(dir, fileName(name))
        await writeFile(path, data, { mode: 0o600 })
        return textContentOf(await run('/usr/bin/mdimport', ['-t', '-d3', path]))
      }),
    exportWith: async (app, data, name) => {
      const type = documentType(name)
      if (!type) throw new Error(`${app} can’t read ${name}.`)
      const { extension } = DOCUMENT_FORMATS[type.format]
      const exported = `${name.replace(/\.[^.]+$/, '')}.${extension}`
      // Asking AppleScript for an app that isn't there opens a "Where is it?" dialog, so check first.
      await run('/usr/bin/open', ['-Ra', app]).catch(() => {
        throw new Error(`${app} isn’t on this Mac, so it can’t read ${name}. Install it from the App Store.`)
      })
      // Quit afterwards only if it wasn't open already: you may be using it.
      const wasRunning = await run('/usr/bin/pgrep', ['-x', app]).then(
        () => true,
        () => false,
      )
      return inTemporaryFolder(async (dir) => {
        // A name of its own, so the script finds this document among any you have open.
        const opened = `pockagent-${randomUUID().slice(0, 8)}`
        const source = join(dir, `${opened}${/\.[^.]+$/.exec(name)?.[0] ?? ''}`)
        const target = join(dir, fileName(exported))
        await writeFile(source, data, { mode: 0o600 })
        // Opened the way Finder opens a file, which gives the app (sandboxed) access to it, in
        // the background; AppleScript's own `open` doesn't, so the app said it couldn't open it.
        await run('/usr/bin/open', ['-g', '-a', app, source])
        const script = exportScript(app, EXPORT_AS[type.format])
        await run('/usr/bin/osascript', ['-e', script, target, opened, wasRunning ? 'stay' : 'quit'], {
          timeout: 120_000,
        }).catch((error: Error & { stderr?: string; killed?: boolean }) => {
          // Its first launch's welcome screen, or a message about the file, waits for a click.
          if (error.killed) {
            throw new Error(
              `${app} didn’t finish reading ${name} in 2 minutes. If it’s showing a welcome screen or a message, close it, then try again.`,
              { cause: error },
            )
          }
          throw new Error(exportError(app, name, error.stderr ?? error.message), { cause: error })
        })
        return { name: exported, data: new Uint8Array(await readFile(target)) }
      })
    },
  }
}

/**
 * The AppleScript that has `app`, which already has the file open, export it to the first
 * argument, then close it, and quit when the third says so. It waits for the document named by the
 * second (opening takes a moment, and importing an `.xls` longer). When the export fails, it still
 * closes the document and quits as asked, then passes the error on, so the app isn't left with a
 * file whose folder is gone. The paths and names come in as arguments, so nothing in a file name
 * can change the script.
 */
export function exportScript(app: ExportApp, as: string): string {
  return [
    'on run argv',
    `  tell application "${app}"`,
    '    set found to {}',
    '    repeat 220 times',
    '      set found to (documents whose name starts with (item 2 of argv))',
    '      if found is not {} then exit repeat',
    '      delay 0.5',
    '    end repeat',
    '    try',
    '      if found is {} then error "It didn’t open the file."',
    '      set opened to item 1 of found',
    `      export opened to (POSIX file (item 1 of argv)) as ${as}`,
    '      close opened saving no',
    '    on error message number code',
    '      try',
    '        close (documents whose name starts with (item 2 of argv)) saving no',
    '      end try',
    '      if (item 3 of argv) is "quit" then quit',
    '      error message number code',
    '    end try',
    '    if (item 3 of argv) is "quit" then quit',
    '  end tell',
    'end run',
  ].join('\n')
}

/** A sentence for why exporting failed: not allowed to control the app (-1743), or what it said. */
function exportError(app: string, name: string, said: string): string {
  if (/-1743|Not authori[sz]ed/i.test(said)) {
    return `pockagent isn’t allowed to control ${app}. Turn it on in System Settings › Privacy & Security › Automation, then try again.`
  }
  const reason = said
    .replace(/^.*?execution error: /s, '')
    .replace(/\s*\(-?\d+\)\s*$/, '')
    .trim()
  return `${app} couldn’t read ${name}${reason ? `: ${reason}` : '.'}`
}

/**
 * The text in `mdimport -t -d3`'s output: its `kMDItemTextContent`, which it prints as a quoted
 * string with `\n`, `\"`, `\\` and `\U00e9` escapes (UTF-16, so an emoji is two), or bare when it
 * needs no quotes. '' when Spotlight found no text.
 */
export function textContentOf(output: string): string {
  const match = /^\s*kMDItemTextContent = (.*);\s*$/m.exec(output)
  if (!match) return ''
  const value = match[1]!
  if (!value.startsWith('"')) return value === '"<null>"' || value === '<null>' ? '' : value
  return value
    .slice(1, -1)
    .replace(/\\(U[0-9a-fA-F]{4}|.)/g, (_, escape: string) =>
      escape.length > 1
        ? String.fromCharCode(parseInt(escape.slice(1), 16))
        : (({ n: '\n', t: '\t', r: '\r' } as Record<string, string>)[escape] ?? escape),
    )
}
