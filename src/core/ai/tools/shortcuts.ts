import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { defineTool, type Tool } from './tool'

/**
 * Apple Shortcuts as tools (9.10): the model lists your shortcuts, then runs one with some text in
 * and reads what it gives back, through macOS's `shortcuts` command. A shortcut can do anything
 * (send a message, change a file), so each run asks first, and "Allow in this chat" covers that one
 * shortcut. What it returns may come from anywhere (a web page, a file), so it counts as outside
 * text (9.19). See docs/concepts/tools.md.
 */

/** Runs `shortcuts` with `args`; resolves to its output. Injected in tests. */
export type RunShortcuts = (args: string[], signal: AbortSignal) => Promise<string>

/** How long a shortcut may run: one waiting on a dialog nobody sees would otherwise never end. */
export const SHORTCUT_TIMEOUT_MS = 2 * 60_000
/** The most of a shortcut's output the model is given. */
export const SHORTCUT_OUTPUT_CHARS = 20_000

const runShortcuts: RunShortcuts = (args, signal) =>
  new Promise((done, fail) => {
    execFile('/usr/bin/shortcuts', args, { signal, timeout: SHORTCUT_TIMEOUT_MS }, (error, stdout, stderr) => {
      if (!error) return done(stdout)
      const said = stderr.trim().split('\n').at(-1)
      fail(new Error(error.killed ? 'The shortcut took too long, so it was stopped.' : said || error.message))
    })
  })

/** The names of your shortcuts, one a line, as the `shortcuts` command lists them. */
export async function shortcutNames(run: RunShortcuts = runShortcuts, signal = new AbortController().signal) {
  return (await run(['list'], signal))
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

/**
 * Runs your shortcut `name` with `input` as its text, and resolves to the text it gives back, cut
 * short past `SHORTCUT_OUTPUT_CHARS`. For run_shortcut, and a structured reply's card (9.22).
 */
export async function runShortcut(
  name: string,
  input: string | undefined,
  signal: AbortSignal,
  run: RunShortcuts = runShortcuts,
): Promise<string> {
  const names = await shortcutNames(run, signal)
  if (!names.includes(name)) throw new Error(`There’s no shortcut called “${name}” any more.`)
  const dir = await mkdtemp(join(tmpdir(), 'pockagent-shortcut-'))
  try {
    const out = join(dir, 'output.txt')
    const args = ['run', '--output-path', out, '--output-type', 'public.plain-text']
    if (input !== undefined) {
      await writeFile(join(dir, 'input.txt'), input)
      args.push('--input-path', join(dir, 'input.txt'))
    }
    // The name last, after `--`: one starting with "-" would otherwise be read as an option.
    await run([...args, '--', name], signal)
    const output = await readFile(out, 'utf8').catch(() => '')
    if (!output.trim()) return `“${name}” ran, and gave nothing back.`
    return output.length > SHORTCUT_OUTPUT_CHARS
      ? `${output.slice(0, SHORTCUT_OUTPUT_CHARS)}\n[Cut short: it gave back ${output.length.toLocaleString('en-US')} characters.]`
      : output
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export function shortcutTools(deps: { run?: RunShortcuts } = {}): Tool[] {
  const run = deps.run ?? runShortcuts
  const list = defineTool({
    name: 'list_shortcuts',
    description:
      'Lists the names of the Apple Shortcuts on the user’s Mac. Use it before run_shortcut, to find one that does what ' +
      'the user asks.',
    inputSchema: z.object({}),
    needsApproval: false,
    describe: () => 'List your shortcuts',
    execute: async (_input: Record<string, never>, { signal }) => {
      const names = await shortcutNames(run, signal)
      return names.length ? names.join('\n') : 'The user has no shortcuts.'
    },
  })
  const runOne = defineTool({
    name: 'run_shortcut',
    forPeople: { title: 'Run your shortcuts', about: 'A model runs one of your Shortcuts' },
    description:
      'Runs one of the user’s Apple Shortcuts by its exact name (from list_shortcuts), with optional text as its ' +
      'input, and returns what it outputs as text. The user is asked first.',
    inputSchema: z.object({
      name: z.string().describe('The shortcut’s exact name.'),
      input: z.string().optional().describe('Text to give the shortcut as its input, if it takes any.'),
    }),
    needsApproval: true,
    readsOutside: true,
    describe: ({ name }: { name: string }) => `Run the shortcut “${name}”`,
    // Allowing one shortcut in a chat doesn't allow them all.
    scope: ({ name }: { name: string }) => name.trim(),
    // Settings → Tools allows one shortcut everywhere, not every shortcut at once.
    scopes: () => shortcutNames(run),
    execute: async ({ name, input }: { name: string; input?: string }, { signal }) => {
      if (!(await shortcutNames(run, signal)).includes(name)) {
        throw new Error(`There’s no shortcut called “${name}”. Its name has to match one from list_shortcuts exactly.`)
      }
      return runShortcut(name, input, signal, run)
    },
  })
  return [list, runOne]
}
