import { folderName, shortPath } from './folders'
import { projectOf } from './projects'
import type { Chat, Project } from './types'

/**
 * Chats by folder (8.7): the sidebar shows one project's chats, or one folder's. A project's are
 * the chats it holds (shared/projects.ts), those in folders inside it too; a folder's are the
 * chats linked to exactly it, for a folder that isn't in a project.
 */
export type ChatFilter = { kind: 'project'; id: string } | { kind: 'folder'; path: string }

/** Whether `chat` is in what `filter` shows. No filter shows every chat. */
export function inFilter(chat: Pick<Chat, 'folder'>, filter: ChatFilter | null, projects: Project[]): boolean {
  if (!filter) return true
  if (filter.kind === 'folder') return chat.folder === filter.path && !projectOf(chat.folder, projects)
  return projectOf(chat.folder, projects)?.id === filter.id
}

/** One thing the sidebar can show the chats of, with how many chats it has. */
export interface FilterChoice {
  filter: ChatFilter
  name: string
  /** Where it is, `~/dev/mangle`, to tell two of a name apart. */
  where: string
  chats: number
}

/**
 * What the sidebar's filter offers: your projects, then the other folders chats are linked to,
 * each most recently active first. A project with no chats yet is listed too, last of the projects.
 * Archived chats count; temporary ones don't.
 */
export function filterChoices(chats: Chat[], projects: Project[], home: string): FilterChoice[] {
  const latest = new Map<string, { at: number; chats: number }>()
  const note = (key: string, at: number): void => {
    const seen = latest.get(key) ?? { at: 0, chats: 0 }
    latest.set(key, { at: Math.max(seen.at, at), chats: seen.chats + 1 })
  }
  for (const chat of chats) {
    // A temporary chat is in no list, so it doesn't make a folder one to pick, or count.
    if (!chat.folder || chat.temporary) continue
    const project = projectOf(chat.folder, projects)
    note(project ? `project:${project.id}` : `folder:${chat.folder}`, chat.lastActiveAt)
  }
  const byActivity = (key: string): number => latest.get(key)?.at ?? 0
  const projectChoices = projects
    .map((p) => ({ key: `project:${p.id}`, p }))
    .sort((a, b) => byActivity(b.key) - byActivity(a.key))
    .map(({ key, p }) => ({
      filter: { kind: 'project' as const, id: p.id },
      name: p.name,
      where: shortPath(p.folder, home),
      chats: latest.get(key)?.chats ?? 0,
    }))
  const folderChoices = [...latest]
    .filter(([key]) => key.startsWith('folder:'))
    .sort(([, a], [, b]) => b.at - a.at)
    .map(([key, { chats: count }]) => {
      const path = key.slice('folder:'.length)
      return {
        filter: { kind: 'folder' as const, path },
        name: folderName(path),
        where: shortPath(path, home),
        chats: count,
      }
    })
  return [...projectChoices, ...folderChoices]
}

/** What a filter is called, for its chip: the project's name or the folder's. Null if it's gone. */
export function filterName(filter: ChatFilter, projects: Project[]): string | null {
  if (filter.kind === 'folder') return folderName(filter.path)
  return projects.find((p) => p.id === filter.id)?.name ?? null
}

/** Where a chat is, for its row: its project's name, else its folder's, else null. */
export function chatPlace(chat: Pick<Chat, 'folder'>, projects: Project[]): string | null {
  if (!chat.folder) return null
  return projectOf(chat.folder, projects)?.name ?? folderName(chat.folder)
}

/**
 * Whether a search matches where a chat is (8.7): its project's name or its folder's path, so
 * "mangle" finds the chats in ~/dev/mangle. Every word has to appear.
 */
export function placeMatches(chat: Pick<Chat, 'folder'>, query: string, projects: Project[]): boolean {
  if (!chat.folder) return false
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return false
  const text = `${projectOf(chat.folder, projects)?.name ?? ''} ${chat.folder}`.toLowerCase()
  return words.every((w) => text.includes(w))
}

/** A saved filter, checked: state.json could hold anything. */
export function readFilter(saved: unknown): ChatFilter | null {
  if (typeof saved !== 'object' || saved === null) return null
  const { kind, id, path } = saved as Record<string, unknown>
  if (kind === 'project' && typeof id === 'string') return { kind, id }
  if (kind === 'folder' && typeof path === 'string') return { kind, path }
  return null
}
