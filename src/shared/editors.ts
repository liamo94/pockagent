/** The editors "Open chat in editor" can open a chat in. */
export const EDITOR_IDS = ['default', 'vscode', 'cursor', 'zed', 'sublime', 'textedit'] as const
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
  zed: { name: 'Zed', bundleId: 'dev.zed.Zed' },
  sublime: { name: 'Sublime Text', bundleId: 'com.sublimetext.4' },
  textedit: { name: 'TextEdit', bundleId: 'com.apple.TextEdit' },
}
