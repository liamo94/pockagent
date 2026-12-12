import { toast } from 'sonner'
import { handoffApp, type HandoffAppId } from '@shared/handoff'
import { api } from './api'
import { useStore } from './store'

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
    const { copied } = await api.handoff.send(chatId, appId, whole)
    toast.success(
      copied
        ? `Copied for ${app.name}: paste it there to carry on.`
        : `Opened in ${app.name}: send it there to carry on.`,
      {
        ...(working ? { id: working } : {}),
      },
    )
  } catch (error) {
    if (working) toast.dismiss(working)
    throw error
  }
}
