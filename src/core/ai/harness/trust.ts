import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fenced } from '../context/build-context'

/**
 * Trusting a folder (Review 3 of Phase 9). A folder can bring its own settings for a harness:
 * Claude Code's `.claude/settings.json`, Codex's `.codex/config.toml`. They can run commands (hooks,
 * MCP servers) and let tools run without asking, so a cloned repo could carry ones that do anything.
 * In the terminal, each harness asks whether you trust a folder before it reads them. pockagent
 * goes by that answer: a folder you trusted there gets its settings here, and any other works
 * without them, with its CLAUDE.md or AGENTS.md sent by pockagent. See docs/concepts/harnesses.md.
 */

/** `folder` and each folder above it, up to `/`. */
export function foldersUp(folder: string): string[] {
  const out: string[] = []
  for (let dir = folder; ; dir = dirname(dir)) {
    out.push(dir)
    if (dirname(dir) === dir) return out
  }
}

/** The top of the git repo `folder` is in, or null outside one. */
export const repoRootOf = (folder: string): string | null =>
  foldersUp(folder).find((dir) => existsSync(join(dir, '.git'))) ?? null

/**
 * Whether Claude Code trusts `folder`: you said yes to its "trust this folder?" question there, or in
 * a folder above it (`hasTrustDialogAccepted` in its `.claude.json`). Running Claude Code through
 * the SDK never asks, so only the terminal sets it.
 */
export function claudeTrusts(configFile: string, folder: string): boolean {
  let projects: Record<string, { hasTrustDialogAccepted?: boolean }>
  try {
    projects = (JSON.parse(readFileSync(configFile, 'utf8')) as { projects?: typeof projects }).projects ?? {}
  } catch {
    return false
  }
  return foldersUp(folder).some((dir) => projects[dir]?.hasTrustDialogAccepted === true)
}

/** Whether Codex trusts `folder`: `trust_level = "trusted"` for it, or a folder above, in its config. */
export const codexTrusts = (projects: Record<string, { trust_level?: string }> | undefined, folder: string): boolean =>
  foldersUp(folder).some((dir) => projects?.[dir]?.trust_level === 'trusted')

/** The most of each instruction file sent, as for a project's (8.6). */
const MAX_FILE = 64 * 1024

/**
 * A folder's instruction file (`CLAUDE.md`, `AGENTS.md`) for a harness that won't read it itself,
 * since the folder isn't trusted: from the repo's top and from the folder, as the harness would.
 * Empty when there's none.
 */
export function folderInstructions(folder: string, name: string): string {
  const root = repoRootOf(folder)
  const dirs = root && root !== folder ? [root, folder] : [folder]
  const files = dirs.flatMap((dir) => {
    try {
      const data = readFileSync(join(dir, name))
      const text = data.subarray(0, MAX_FILE).toString('utf8').trim()
      return text ? [`<file name="${join(dir, name)}">\n${fenced(text)}\n</file>`] : []
    } catch {
      return []
    }
  })
  if (files.length === 0) return ''
  return `This folder's own instructions, from its ${name}:\n\n${files.join('\n')}`
}
