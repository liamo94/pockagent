/** Whether `dir` is one of PATH's folders (10.8), written with or without a trailing slash. */
export function onPathIn(path: string, dir: string): boolean {
  const plain = (folder: string): string => folder.replace(/\/+$/, '')
  return path.split(':').some((folder) => plain(folder) === plain(dir))
}
