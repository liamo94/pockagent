/**
 * How an editor opens a file at a line, for a link to code in a reply (shared/code-links.ts). Each
 * editor has its own way: VS Code and the editors built from it, and Sublime Text, a command they
 * ship (`code --goto`, `subl`), Zed its own link, Xcode `xed`. Null for an editor with no way
 * (TextEdit), which then opens the file at the top.
 *
 * Not VS Code's `vscode://file/…` link: VS Code asks before opening a local file from one
 * (`security.promptForLocalFileProtocolHandling`, on by default), and its forks inherit that.
 */

export type OpenAtLine =
  /** A link the editor's app handles. */
  | { url: string }
  /** A command inside the editor's app (`inApp`, from its .app folder) or the system's (`file`). */
  | { inApp: string; args: string[] }
  | { file: string; args: string[] }

/** The command inside VS Code and its forks, by their bundle IDs. Each takes `--goto file:line:col`. */
const GOTO_COMMANDS: Record<string, string> = {
  'com.microsoft.VSCode': 'code',
  'com.microsoft.VSCodeInsiders': 'code-insiders',
  'com.todesktop.230313mzl4w4u92': 'cursor',
  'com.exafunction.windsurf': 'windsurf',
}

const ZED = new Set(['dev.zed.Zed', 'dev.zed.Zed-Preview'])

/** Each folder of a path as a link has it: `My App` as `My%20App`, the slashes kept. */
const linkPath = (path: string): string => path.split('/').map(encodeURIComponent).join('/')

/** `path` is the file's full path. */
export function openAtLine(bundleId: string, path: string, line: number, column: number | null): OpenAtLine | null {
  const at = `${line}:${column ?? 1}`
  const command = GOTO_COMMANDS[bundleId]
  // `path` is always a full path (main follows links first), so it never reads as an option.
  if (command) return { inApp: `Contents/Resources/app/bin/${command}`, args: ['--goto', `${path}:${at}`] }
  if (ZED.has(bundleId)) return { url: `zed://file${linkPath(path)}:${at}` }
  if (bundleId.startsWith('com.sublimetext.'))
    return { inApp: 'Contents/SharedSupport/bin/subl', args: [`${path}:${at}`] }
  if (bundleId === 'com.apple.dt.Xcode') return { file: '/usr/bin/xed', args: ['--line', String(line), path] }
  return null
}
