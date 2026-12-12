/**
 * `!` commands (8.5, core/shell/shell-command.ts): a message you type starting with `!` runs its
 * first line in the chat's folder, and what it prints is attached as text named `$ git diff`, for
 * the model to read alongside your question. See docs/concepts/context.md.
 */

/** How a command ended, as main reports it. */
export interface CommandRun {
  output: string
  exitCode: number | null
  timedOut: boolean
  truncated: boolean
}

/**
 * The command in a draft that starts with `!` (its first line, without the `!`) and the text left
 * after it. Null when there's no command: no `!` first, or nothing after it.
 */
export function commandLine(text: string): { command: string; rest: string } | null {
  if (!text.startsWith('!')) return null
  const end = text.indexOf('\n')
  const command = (end < 0 ? text.slice(1) : text.slice(1, end)).trim()
  return command ? { command, rest: end < 0 ? '' : text.slice(end + 1) } : null
}

const PREFIX = '$ '
/** The longest command a name shows in full. */
const NAME_CHARS = 80

/** What a command's output is called: `$ git diff`, as a terminal shows what was run. */
export const commandName = (command: string): string =>
  PREFIX + (command.length > NAME_CHARS ? `${command.slice(0, NAME_CHARS - 1)}…` : command)

/** The command an output's name shows (`git diff` for `$ git diff`), or null for any other attachment. */
export const commandOf = (name: string): string | null => (name.startsWith(PREFIX) ? name.slice(PREFIX.length) : null)

/**
 * What the model reads: the command, the folder it ran in (by name, not its full path), how it
 * ended, then what it printed.
 */
export function commandText(command: string, folder: string, run: CommandRun): string {
  const ended = run.timedOut
    ? 'stopped after 30 seconds'
    : run.exitCode === null
      ? 'stopped'
      : `exit code ${run.exitCode}`
  const notes = run.truncated ? '\n\n[Part of the output was left out: it was too long.]' : ''
  return `${PREFIX}${command}\n(in ${folder}, ${ended})\n\n${run.output || '(no output)'}${notes}`
}
