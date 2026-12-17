/**
 * An agent's to-do list, as it keeps it: Claude Code's TodoWrite (which it gives older models
 * only) and Codex's plan (`turn/plan/updated`, shown as an `update_plan` call). Each update is the
 * whole list again, so the reply shows the latest one as a checklist.
 */

export interface ChecklistItem {
  text: string
  status: 'pending' | 'active' | 'done'
}

/** The tools whose input is the agent's to-do list. */
const CHECKLIST_TOOLS = ['TodoWrite', 'update_plan']

export const isChecklistTool = (toolName: string): boolean => CHECKLIST_TOOLS.includes(toolName)

const str = (value: unknown): string => (typeof value === 'string' ? value : '')

const STATUS: Record<string, ChecklistItem['status']> = {
  pending: 'pending',
  in_progress: 'active',
  inProgress: 'active',
  completed: 'done',
}

/** The list a call sets, or null if it isn't one. An item underway reads as what it's doing. */
export function checklistOf(toolName: string, input: unknown): ChecklistItem[] | null {
  if (!isChecklistTool(toolName)) return null
  const raw = input as { todos?: unknown; plan?: unknown } | null
  const list = toolName === 'TodoWrite' ? raw?.todos : raw?.plan
  if (!Array.isArray(list)) return null
  return list.flatMap((item: Record<string, unknown>): ChecklistItem[] => {
    const status = STATUS[str(item.status)] ?? 'pending'
    const text = (status === 'active' && str(item.activeForm)) || str(item.content) || str(item.step)
    return text ? [{ text, status }] : []
  })
}
