import { availableModel } from './model-ref'
import { findPersona, personaSettings } from './personas'
import type { ChatSettings, ModelInfo, ModelRef, Persona, Project } from './types'

/**
 * Projects (8.6): a project is a folder, the way Claude Code works on one, not a group of chats.
 * A chat linked to its folder, or to a folder inside it, is in it, so a chat joins and leaves a
 * project as its folder changes. See docs/concepts/context.md.
 */

/** Whether `folder` is `root` or inside it. */
export const isWithin = (folder: string, root: string): boolean =>
  folder === root || folder.startsWith(root.endsWith('/') ? root : `${root}/`)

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
