/**
 * The editors Settings → Editor offers: where links to code in replies, Find file, Changes and "Open
 * chat in editor" open files.
 */
export const EDITOR_IDS = ['default', 'vscode', 'cursor', 'windsurf', 'zed', 'sublime', 'xcode', 'textedit'] as const
export type EditorId = (typeof EDITOR_IDS)[number]

interface Editor {
  name: string
  /** macOS opens the app by its bundle ID (`open -b`), wherever it's installed. None means the default app for .md files. */
  bundleId?: string
}

export const EDITORS: Record<EditorId, Editor> = {
  default: { name: 'Default app' },
  vscode: { name: 'VS Code', bundleId: 'com.microsoft.VSCode' },
  cursor: { name: 'Cursor', bundleId: 'com.todesktop.230313mzl4w4u92' },
  windsurf: { name: 'Windsurf', bundleId: 'com.exafunction.windsurf' },
  zed: { name: 'Zed', bundleId: 'dev.zed.Zed' },
  sublime: { name: 'Sublime Text', bundleId: 'com.sublimetext.4' },
  xcode: { name: 'Xcode', bundleId: 'com.apple.dt.Xcode' },
  textedit: { name: 'TextEdit', bundleId: 'com.apple.TextEdit' },
}
