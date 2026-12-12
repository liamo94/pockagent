import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { folderName } from '@shared/folders'
import { isWithin, projectOf } from '@shared/projects'
import type { Project } from '@shared/types'
import { agentSessionFolders } from './working-folder'

/**
 * Projects on disk (8.6): the instruction files coding agents read, and telling which folders
 * they already work in, so linking one makes it a project by itself.
 */

/** The files Claude Code and Codex read for a folder's instructions, in the order they're sent. */
export const AGENT_FILES = ['CLAUDE.md', 'AGENTS.md']
/** The most of each file sent. A long one is cut, saying so. */
const MAX_AGENT_FILE = 64 * 1024

/**
 * A project folder's CLAUDE.md and AGENTS.md, read now, so an edit reaches the next message. One
 * that's the same as another (AGENTS.md is often a copy) goes once. Missing ones are left out.
 */
export async function readAgentFiles(folder: string): Promise<{ name: string; text: string }[]> {
  const files: { name: string; text: string }[] = []
  for (const name of AGENT_FILES) {
    const data = await readFile(join(folder, name)).catch(() => null)
    if (!data) continue
    const whole = data.toString('utf8').trim()
    const text =
      data.length > MAX_AGENT_FILE ? `${data.subarray(0, MAX_AGENT_FILE).toString('utf8')}\n…(cut short)` : whole
    if (text && !files.some((f) => f.text === text)) files.push({ name, text })
  }
  return files
}

/**
 * Whether `folder` is one a coding agent works in: it has a CLAUDE.md or AGENTS.md, or Claude
 * Code or Codex has run there (their session files under `home`).
 */
export async function isAgentFolder(folder: string, home: string): Promise<boolean> {
  const files = await Promise.all(
    AGENT_FILES.map((name) =>
      stat(join(folder, name)).then(
        (s) => s.isFile(),
        () => false,
      ),
    ),
  )
  return files.some(Boolean) || (await agentSessionFolders(home)).has(folder)
}

/**
 * The project to make when `folder` is linked, or null: an agent folder that isn't in a project
 * yet becomes one by itself, named after the folder, sending its CLAUDE.md. Others you make one.
 * Never your home folder, or one it's in: Claude Code is often run there, and a project there would
 * hold every chat with a folder.
 */
export async function agentProject(
  folder: string,
  projects: Project[],
  home: string,
): Promise<{ name: string; folder: string } | null> {
  if (isWithin(home, folder) || projectOf(folder, projects) || !(await isAgentFolder(folder, home))) return null
  return { name: folderName(folder), folder }
}
