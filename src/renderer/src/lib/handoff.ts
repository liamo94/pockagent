import { toast } from 'sonner'
import { handoffApp, type HandoffAppId, type HandoffChoice } from '@shared/handoff'
import { api } from './api'
import { useStore } from './store'

/** Names main last gave, "claude in Ghostty", for the action panel, which only has the ID. */
const names = new Map<HandoffAppId, string>()

/** The apps Continue on… can use, remembering their names for handoffName. */
export async function handoffApps(): Promise<HandoffChoice[]> {
  const apps = await api.handoff.apps()
  for (const app of apps) names.set(app.id, app.name)
  return apps
}

/** What `id` is called: by your terminal for claude and codex, once the list has been asked for. */
export const handoffName = (id: HandoffAppId): string | undefined => {
  const app = handoffApp(id)
  return app && (names.get(app.id) ?? app.name)
}

/**
 * Hands the chat on screen to another app (8.8): a summary, or the whole chat. A toast shows while
 * the summary is written, then says where it went, or that it's copied for you to paste.
 */
export async function continueOn(appId: HandoffAppId, whole: boolean): Promise<void> {
  const chatId = useStore.getState().currentChatId
  const app = handoffApp(appId)
  if (!chatId || !app) return
  const working = whole ? null : toast.loading('Writing a summary to hand on…')
  try {
    const { copied, name } = await api.handoff.send(chatId, appId, whole)
    toast.success(
      copied ? `Copied for ${name}: paste it there to carry on.` : `Opened in ${name}: send it there to carry on.`,
      {
        ...(working ? { id: working } : {}),
      },
    )
  } catch (error) {
    if (working) toast.dismiss(working)
    throw error
  }
}
