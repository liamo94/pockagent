import { api } from './api'
import { useStore } from './store'

/** Makes the chat's folder a project (8.6), and opens it in Settings to fill in. */
export async function makeProject(folder: string | null): Promise<void> {
  if (!folder) return
  const project = await api.projects.create(folder)
  useStore.getState().editProject(project.id)
}
