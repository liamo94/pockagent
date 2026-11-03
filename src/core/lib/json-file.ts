import { readFileSync, renameSync, writeFileSync } from 'node:fs'

/** Reads a JSON file, or returns `fallback` when it's missing or unreadable. */
export function readJson<T>(path: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T
  } catch {
    return fallback
  }
}

/** Writes via a temp file so a crash mid-write can't leave half a file behind. */
export function writeJson(path: string, value: unknown): void {
  const temp = `${path}.tmp`
  writeFileSync(temp, JSON.stringify(value, null, 2))
  renameSync(temp, path)
}
