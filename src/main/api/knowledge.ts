import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const knowledgeApi = ({
  knowledge,
  projectKnowledge,
}: Pick<AppContext, 'knowledge' | 'projectKnowledge'>): ApiGroups['knowledge'] => {
  /** Only a folder a project uses: the window can't have any folder on the Mac read. */
  const used = (folder: string): string => {
    if (!projectKnowledge.folders().has(folder)) throw new Error('That folder isn’t a project’s knowledge folder.')
    return folder
  }
  return {
    status: (folder) => knowledge.status(used(folder)),
    index: async (folder) => void projectKnowledge.indexAgain(used(folder)),
    contents: (folder) => knowledge.contents(used(folder)),
    answer: async (folder, yes) => void knowledge.answer(used(folder), yes),
    stop: async (folder) => knowledge.stop(used(folder)),
  }
}
