import { closeSync, fchmodSync, fsyncSync, openSync, readFileSync, renameSync, writeFileSync } from 'node:fs'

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
  writeSynced(path, JSON.stringify(value, null, 2))
}

/**
 * Writes `path` whole or not at all: to a temp file, on the disk (fsync) before it's renamed over
 * the old one. Without the fsync a power cut can keep the rename but not the bytes, leaving an
 * empty file where database.key or keys.json was.
 */
export function writeSynced(path: string, data: string, mode?: number): void {
  const temp = `${path}.tmp`
  const fd = openSync(temp, 'w', mode)
  try {
    // A temp file left by a crash keeps its own mode otherwise.
    if (mode !== undefined) fchmodSync(fd, mode)
    writeFileSync(fd, data)
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
  renameSync(temp, path)
}
