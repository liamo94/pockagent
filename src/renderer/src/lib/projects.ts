import type { Project } from '@shared/types'
import { api } from './api'
import { useStore } from './store'

/** Gives the chat's folder project settings of its own (8.6), and opens them in Settings to fill in. */
export async function makeProject(folder: string | null): Promise<void> {
  if (!folder) return
  const project = await api.projects.create(folder)
  useStore.getState().editProject(project.id)
}

/**
 * Project settings for the chat's folder: the project it's in, or, for a folder no one has set up
 * yet, new settings named after it. Every linked folder is a project (Liam, 26 December 2026).
 */
export async function openProjectSettings(folder: string | null, project: Project | null): Promise<void> {
  if (project) useStore.getState().editProject(project.id)
  else await makeProject(folder)
}
