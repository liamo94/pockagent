import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

/** Carry on when done: the chat list's Waiting, and its Stop waiting. */
export const carryOnsApi = ({ carryOns }: AppContext): ApiGroups['carryOns'] => ({
  list: async () => carryOns.list(),
  cancel: async (id) => {
    if (typeof id === 'string') carryOns.cancel(id)
  },
  forget: async (chatId) => {
    if (typeof chatId === 'string') carryOns.forget(chatId)
  },
})
