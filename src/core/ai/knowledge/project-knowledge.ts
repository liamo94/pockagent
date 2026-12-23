import { projectOf } from '@shared/projects'
import type { Chat, Project } from '@shared/types'
import { knowledgeTools } from '../tools/knowledge'
import type { Tool } from '../tools/tool'
import type { KnowledgeIndex } from './knowledge-index'

/**
 * Which projects have a knowledge folder (14.9), kept as the projects change: a folder a project
 * starts using is indexed, one no project uses any more is forgotten, and a chat in a project gets
 * the tools to search its folder.
 */
export class ProjectKnowledge {
  private projects: Project[] = []

  constructor(private readonly index: Pick<KnowledgeIndex, 'index' | 'remove' | 'search' | 'files' | 'passagesOf'>) {}

  /** The projects as they are now. The first time, every knowledge folder is read for what changed. */
  sync(projects: Project[]): void {
    const before = this.folders()
    this.projects = projects
    const now = this.folders()
    for (const folder of now) if (!before.has(folder)) void this.index.index(folder)
    for (const folder of before) if (!now.has(folder)) void this.index.remove(folder)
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
