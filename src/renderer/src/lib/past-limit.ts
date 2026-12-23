import { toast } from 'sonner'
import { pastLimitMessage, spendingToast } from '@shared/spending'
import type { ModelRef } from '@shared/types'
import { api, reportErrors } from './api'
import { useStore } from './store'

/**
 * Starts a reply from the chat itself (Regenerate, Rerun with model, Continue, an edit) and shows its
 * error if it fails. Past a spending limit (14.4) main refuses it, and the toast offers Keep going,
 * which keeps going past that limit until the day or month ends and tries again (Review 1): the
 * composer's bar can't, since it keeps going only for the chat's model, and Rerun may use another.
 * `model`: the one the reply is for, when it isn't the chat's.
 */
export function startReply(call: () => Promise<unknown>, chatId: string, model?: ModelRef): void {
  void call().catch(async (error: Error) => {
    const of = model ?? useStore.getState().chats.find((c) => c.id === chatId)?.model
    const past = of ? await api.usage.stops(of).catch(() => null) : null
    if (!of || !past || error.message !== pastLimitMessage(past)) return void toast.error(error.message)
    toast.warning(spendingToast(past), {
      description: `It didn’t go. Keep going past it ${past.limit.per === 'day' ? 'today' : 'this month'}, or raise the limit in Settings → Usage.`,
      action: { label: 'Keep going', onClick: () => reportErrors(api.usage.keepGoing(of).then(call)) },
    })
  })
}
