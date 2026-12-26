import { folderName } from './folders'
import { availableModel } from './model-ref'
import { findPersona, personaSettings } from './personas'
import type { ChatSettings, ModelInfo, ModelRef, Persona, Project } from './types'

/**
 * Projects (8.6): a project is a folder, the way Claude Code works on one, not a group of chats.
 * A chat linked to its folder, or to a folder inside it, is in it, so a chat joins and leaves a
 * project as its folder changes. See docs/concepts/context.md.
 *
 * Every folder a chat is linked to is called a project (Liam, 26 December 2026). A `Project` here
 * is one whose settings you've opened: its name, instructions and knowledge folder. A folder
 * without one is a project named after the folder, with none of those.
 */

/** What the project a chat linked to `folder` is called: its own name, or the folder's. */
export const projectName = (folder: string, project: Pick<Project, 'name' | 'folder'> | null | undefined): string =>
  project?.folder === folder ? project.name : folderName(folder)

/** Whether `folder` is `root` or inside it. */
export const isWithin = (folder: string, root: string): boolean =>
  folder === root || folder.startsWith(root.endsWith('/') ? root : `${root}/`)

/**
 * Whether `folder` can have project settings: not your home folder, or one it's in. A project
 * there would take in every chat linked anywhere under it (Review 3 of Phase 8).
 */
export const canBeProject = (folder: string, home: string): boolean => !isWithin(home, folder)

/** The project a chat linked to `folder` is in: the closest one, when projects sit inside others. */
export function projectOf(folder: string | null | undefined, projects: Project[]): Project | null {
  if (!folder) return null
  let found: Project | null = null
  for (const project of projects) {
    if (isWithin(folder, project.folder) && (!found || project.folder.length > found.folder.length)) found = project
  }
  return found
}

/**
 * What a new chat in `project` starts with: its persona's system prompt, model and level, then
 * its own model and level over those. A model whose provider isn't connected is left out, and
 * named in `missingModel`. `models` is every model the connected providers have.
 */
export function projectSettings(
  project: Project,
  personas: Persona[],
  models: ModelInfo[],
): { settings: ChatSettings; missingModel: ModelRef | null } {
  const persona = findPersona(personas, project.personaId)
  const fromPersona = persona ? personaSettings(persona, models) : { settings: {}, missingModel: null }
  const model = project.model && availableModel(models, project.model) ? project.model : null
  return {
    settings: {
      ...fromPersona.settings,
      ...(model ? { model } : {}),
      ...(project.reasoning ? { reasoning: project.reasoning } : {}),
    },
    missingModel: project.model && !model ? project.model : fromPersona.missingModel,
  }
}
