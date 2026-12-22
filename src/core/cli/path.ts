import { basename, join } from 'node:path'

/** Whether `dir` is one of PATH's folders (10.8), written with or without a trailing slash. */
export function onPathIn(path: string, dir: string): boolean {
  const plain = (folder: string): string => folder.replace(/\/+$/, '')
  return path.split(':').some((folder) => plain(folder) === plain(dir))
}

/** The comment above the line Add to PATH writes, so it's written once and you can tell whose it is. */
export const PROFILE_MARK = '# Added by pockagent, for its command-line tool (Settings → General).'

/**
 * Where Add to PATH writes (CLI review): the file a login shell reads, as Terminal's are, after
 * macOS's own PATH (/etc/zprofile's path_helper), so it isn't put back behind it. zsh's
 * ~/.zprofile and bash's ~/.bash_profile; null for another shell, which gets the line to add.
 */
export function profileFor(shell: string, home: string): string | null {
  const name = basename(shell)
  if (name === 'zsh') return join(home, '.zprofile')
  if (name === 'bash') return join(home, '.bash_profile')
  return null
}

/** The line that puts `dir` first on PATH, with `$HOME` for your home, as you'd type it. */
export function pathLine(dir: string, home: string): string {
  const shown = dir === home || dir.startsWith(`${home}/`) ? `$HOME${dir.slice(home.length)}` : dir
  return `export PATH="${shown}:$PATH"`
}

/** A profile with the line added at its end, once; null when pockagent's line is there already. */
export function withPathLine(profile: string, line: string): string | null {
  if (profile.includes(PROFILE_MARK)) return null
  const gap = !profile ? '' : profile.endsWith('\n\n') ? '' : profile.endsWith('\n') ? '\n' : '\n\n'
  return `${profile}${gap}${PROFILE_MARK}\n${line}\n`
}
