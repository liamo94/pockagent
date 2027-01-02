import { folderName, shortPath } from './folders'
import { projectOf } from './projects'
import { allTags, colorOf, hasTag } from './tags'
import type { Chat, Project } from './types'
import { unlisted } from './hand-offs'

/**
 * Chats by folder (8.7): the sidebar shows one project's chats, or one folder's. A project's are
 * the chats it holds (shared/projects.ts), those in folders inside it too; a folder's are the
 * chats linked to exactly it, for a folder that isn't in a project. Or one tag's (11.2).
 */
export type ChatFilter =
  | { kind: 'project'; id: string }
  | { kind: 'folder'; path: string }
  | { kind: 'tag'; name: string }
  /** Chats linked to no folder (12.19). */
  | { kind: 'no-folder' }
  /** Chats where Claude Code or Codex changed files (12.19). */
  | { kind: 'changed' }

/** Tells filters apart, for a list's keys. */
export const filterKey = (filter: ChatFilter): string =>
  filter.kind === 'project'
    ? `project:${filter.id}`
    : filter.kind === 'folder'
      ? `folder:${filter.path}`
      : filter.kind === 'tag'
        ? `tag:${filter.name}`
        : filter.kind

/** Whether `chat` is in what `filter` shows. No filter shows every chat. */
export function inFilter(
  chat: Pick<Chat, 'folder' | 'tags' | 'changedFiles'>,
  filter: ChatFilter | null,
  projects: Project[],
): boolean {
  if (!filter) return true
  if (filter.kind === 'no-folder') return !chat.folder
  if (filter.kind === 'changed') return chat.changedFiles
  if (filter.kind === 'tag') return hasTag(chat, filter.name)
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
 * then your tags (11.2), each most recently active first, then No project and Changed files
 * (12.19), when they'd show something and aren't every chat. A project with no chats yet is
 * listed too, last of the projects. Archived chats count; temporary ones don't.
 */
export function filterChoices(chats: Chat[], projects: Project[], home: string): FilterChoice[] {
  const latest = new Map<string, { at: number; chats: number }>()
  const note = (key: string, at: number): void => {
    const seen = latest.get(key) ?? { at: 0, chats: 0 }
    latest.set(key, { at: Math.max(seen.at, at), chats: seen.chats + 1 })
  }
  for (const chat of chats) {
    // A temporary chat or a worker is in no list, so it doesn't make a folder one to pick, or count.
    if (!chat.folder || unlisted(chat)) continue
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
  const tagChoices = allTags(chats).map((t) => ({
    filter: { kind: 'tag' as const, name: t.name },
    name: `#${t.name}`,
    where: 'Tag',
    chats: t.chats,
  }))
  const listed = chats.filter((c) => !unlisted(c))
  const noFolder = listed.filter((c) => !c.folder).length
  const changed = listed.filter((c) => c.changedFiles).length
  const lastChoices = [
    // Only once some chats have a folder: before that, it's every chat.
    ...(noFolder > 0 && noFolder < listed.length
      ? [{ filter: { kind: 'no-folder' as const }, name: 'No project', where: '', chats: noFolder }]
      : []),
    ...(changed > 0
      ? [{ filter: { kind: 'changed' as const }, name: 'Changed files', where: '', chats: changed }]
      : []),
  ]
  return [...projectChoices, ...folderChoices, ...tagChoices, ...lastChoices]
}

/**
 * What a filter is called, for its chip: the project's name, the folder's or the tag's (#tax).
 * Null if the project's gone.
 */
export function filterName(filter: ChatFilter, projects: Project[]): string | null {
  if (filter.kind === 'tag') return `#${filter.name}`
  if (filter.kind === 'no-folder') return 'No project'
  if (filter.kind === 'changed') return 'Changed files'
  if (filter.kind === 'folder') return folderName(filter.path)
  return projects.find((p) => p.id === filter.id)?.name ?? null
}

/** Where a chat is, for its row: a name, and a colour for its folder icon (`--tag-<color>`). */
export interface Place {
  name: string
  color: number
}

/**
 * Where a chat is: its project's name, else its folder's, else null. Its colour (Liam's list) is
 * picked from the project, else the folder's path, so every chat there has the same one, and a
 * project's keeps it when you rename the project.
 */
export function chatPlace(chat: Pick<Chat, 'folder'>, projects: Project[]): Place | null {
  if (!chat.folder) return null
  const project = projectOf(chat.folder, projects)
  return project
    ? { name: project.name, color: colorOf(project.id) }
    : { name: folderName(chat.folder), color: colorOf(chat.folder) }
}

/**
 * Whether a search matches where a chat is (8.7): its project's name or its folder's path, so
 * "mangle" finds the chats in ~/dev/mangle. Or its tags (11.2), with or without the `#`. Every
 * word has to appear.
 */
export function placeMatches(chat: Pick<Chat, 'folder' | 'tags'>, query: string, projects: Project[]): boolean {
  if (!chat.folder && chat.tags.length === 0) return false
  const words = query.toLowerCase().replace(/#/g, ' ').split(/\s+/).filter(Boolean)
  if (words.length === 0) return false
  const place = chat.folder ? `${projectOf(chat.folder, projects)?.name ?? ''} ${chat.folder}` : ''
  const text = `${place} ${chat.tags.join(' ')}`.toLowerCase()
  return words.every((w) => text.includes(w))
}

/** A saved filter, checked: state.json could hold anything. */
export function readFilter(saved: unknown): ChatFilter | null {
  if (typeof saved !== 'object' || saved === null) return null
  const { kind, id, path, name } = saved as Record<string, unknown>
  if (kind === 'project' && typeof id === 'string') return { kind, id }
  if (kind === 'folder' && typeof path === 'string') return { kind, path }
  if (kind === 'tag' && typeof name === 'string') return { kind, name }
  if (kind === 'no-folder' || kind === 'changed') return { kind }
  return null
}
