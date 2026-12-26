/**
 * How an editor opens a file at a line, for a link to code in a reply (shared/code-links.ts). Each
 * editor has its own way: VS Code and its forks take a `vscode://file/…:42:7` link, Zed its own,
 * Sublime Text and Xcode a command they ship. Null for an editor with no way (TextEdit), which
 * then opens the file at the top.
 */

export type OpenAtLine =
  /** A link the editor's app handles. */
  | { url: string }
  /** A command inside the editor's app (`inApp`, from its .app folder) or the system's (`file`). */
  | { inApp: string; args: string[] }
  | { file: string; args: string[] }

/** The link scheme of VS Code and the editors built from it, by their bundle IDs. */
const FILE_LINKS: Record<string, string> = {
  'com.microsoft.VSCode': 'vscode',
  'com.microsoft.VSCodeInsiders': 'vscode-insiders',
  'com.todesktop.230313mzl4w4u92': 'cursor',
  'com.exafunction.windsurf': 'windsurf',
  'dev.zed.Zed': 'zed',
  'dev.zed.Zed-Preview': 'zed',
}

/** Each folder of a path as a link has it: `My App` as `My%20App`, the slashes kept. */
const linkPath = (path: string): string => path.split('/').map(encodeURIComponent).join('/')

export function openAtLine(bundleId: string, path: string, line: number, column: number | null): OpenAtLine | null {
  const at = `${line}:${column ?? 1}`
  const scheme = FILE_LINKS[bundleId]
  if (scheme) return { url: `${scheme}://file${linkPath(path)}:${at}` }
  if (bundleId.startsWith('com.sublimetext.'))
    return { inApp: 'Contents/SharedSupport/bin/subl', args: [`${path}:${at}`] }
  if (bundleId === 'com.apple.dt.Xcode') return { file: '/usr/bin/xed', args: ['--line', String(line), path] }
  return null
}
