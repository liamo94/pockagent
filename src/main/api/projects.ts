import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { agentProject, AGENT_FILES } from '@core/folders/projects'
import type { ApiGroups } from '@shared/api'
import { folderName } from '@shared/folders'
import { canBeProject, projectOf } from '@shared/projects'
import type { AppContext } from '../app-context'

const exists = (path: string, folder: boolean): Promise<boolean> =>
  stat(path).then(
    (info) => (folder ? info.isDirectory() : info.isFile()),
    () => false,
  )

export const projectsApi = ({ store, emit, worktrees }: AppContext): ApiGroups['projects'] => {
  /** Runs a change, then tells the UI to reload the projects. */
  const changing =
    <A extends unknown[], R>(change: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      const result = await change(...args)
      emit({ type: 'projects-changed' })
      return result
    }
  const project = async (id: string) => {
    const found = (await store.listProjects()).find((p) => p.id === id)
    if (!found) throw new Error('That project no longer exists.')
    return found
  }
  return {
    list: () => store.listProjects(),
    // A folder that's a project already stays one project: you get that one back.
    // Never your home folder: now that any linked folder's Project settings… make one, it's one
    // click from a chat linked there (Liam, 26 December 2026).
    create: changing(async (folder: string, name?: string) => {
      if (!canBeProject(folder, homedir()))
        throw new Error(
          'Your home folder can’t have project settings: every chat in a folder under it would take them.',
        )
      return (
        (await store.listProjects()).find((p) => p.folder === folder) ??
        store.createProject(name?.trim() || folderName(folder), folder)
      )
    }),
    update: changing(async (id: string, patch) => {
      await store.updateProject(
        id,
        patch.name === undefined ? patch : { ...patch, name: patch.name.trim() || 'Untitled' },
      )
    }),
    delete: changing((id: string) => store.deleteProject(id)),
    async linked(folder) {
      const projects = await store.listProjects()
      const made = await agentProject(folder, projects, homedir())
      if (!made) return projectOf(folder, projects)
      const created = await store.createProject(made.name, made.folder, true)
      emit({ type: 'projects-changed' })
      return created
    },
    async check(id) {
      const { folder } = await project(id)
      const found = await Promise.all(AGENT_FILES.map((name) => exists(join(folder, name), false)))
      return {
        missing: !(await exists(folder, true)),
        agentFiles: AGENT_FILES.filter((_, i) => found[i]),
        git: worktrees.canHave(folder),
      }
    },
  }
}
