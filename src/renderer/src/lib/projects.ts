import { toast } from 'sonner'
import { projectOf } from '@shared/projects'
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

/**
 * Turns the project's "New chats get their own worktree" (15.1) on or off, making its settings
 * first for a folder no one has set up yet. Refused outside a git repo, saying so.
 */
export async function toggleProjectWorktrees(folder: string | null): Promise<void> {
  if (!folder) return
  const project = projectOf(folder, useStore.getState().projects) ?? (await api.projects.create(folder))
  const own = !project.worktrees.own
  if (own && !(await api.projects.check(project.id)).git)
    throw new Error(`${project.name} isn’t in a git repo with a commit, so its chats can’t have their own worktrees.`)
  await api.projects.update(project.id, { worktrees: { ...project.worktrees, own } })
  toast.success(
    own ? `New chats in ${project.name} get their own worktree.` : `New chats in ${project.name} work in the project.`,
  )
}
