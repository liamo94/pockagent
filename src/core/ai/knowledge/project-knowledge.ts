import { projectOf } from '@shared/projects'
import type { Chat, Project } from '@shared/types'
import { knowledgeTools } from '../tools/knowledge'
import type { Tool } from '../tools/tool'
import { FolderWatcher, type Watch } from './folder-watch'
import type { KnowledgeIndex } from './knowledge-index'

/**
 * Which projects have a knowledge folder (14.9), kept as the projects change: a folder a project
 * starts using is indexed, one no project uses any more is forgotten, and a chat in a project gets
 * the tools to search its folder. Each folder is watched while a project uses it, so what changes in
 * it is indexed (14.10).
 */
export class ProjectKnowledge {
  private projects: Project[] = []
  private synced = false
  private readonly watcher: FolderWatcher

  constructor(
    private readonly index: Pick<
      KnowledgeIndex,
      'index' | 'indexAgain' | 'changed' | 'remove' | 'prune' | 'search' | 'files' | 'passagesOf'
    >,
    watch?: Watch,
  ) {
    this.watcher = new FolderWatcher((folder) => this.index.changed(folder), watch)
  }

  /** The projects as they are now. The first time, every knowledge folder is read for what changed. */
  sync(projects: Project[]): void {
    const before = this.folders()
    this.projects = projects
    const now = this.folders()
    for (const folder of now) if (!before.has(folder)) void this.index.index(folder)
    for (const folder of before) if (!now.has(folder)) void this.index.remove(folder)
    this.watcher.set(now)
    // The first time, folders kept from before that no project uses now go (Review).
    if (!this.synced) void this.index.prune(() => this.folders())
    this.synced = true
  }

  /** Index again: reads what changed, and watches the folder again if it had gone (a drive back). */
  indexAgain(folder: string): Promise<void> {
    this.watcher.start(folder)
    return this.index.indexAgain(folder)
  }

  /** Stops watching every folder, as the app quits. */
  close(): void {
    this.watcher.close()
  }

  /** The knowledge folders projects use, each once. */
  folders(): Set<string> {
    return new Set(this.projects.flatMap((p) => (p.knowledge ? [p.knowledge] : [])))
  }

  /** search_knowledge and read_knowledge for a chat in a project with a knowledge folder; else none. */
  toolsFor(chat: Pick<Chat, 'folder'>): Tool[] {
    const project = projectOf(chat.folder, this.projects)
    const folder = project?.knowledge
    if (!project || !folder) return []
    return knowledgeTools({
      project: project.name,
      search: (query, top, chatId) => this.index.search(folder, query, top, chatId),
      files: async () => this.index.files(folder),
      passages: async (path) => this.index.passagesOf(folder, path),
    })
  }
}
