import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

const named = (name: string): string => name.trim() || 'Pinned'

export const pinsApi = ({ store, emit }: AppContext): ApiGroups['pins'] => ({
  list: (chatId) => store.listPins(chatId),
  add: async (chatId, pin) => {
    const added = await store.addPin(chatId, { ...pin, name: named(pin.name) })
    emit({ type: 'pins-changed', chatId })
    return added
  },
  update: async (id, patch) => {
    const pin = await store.updatePin(id, patch.name === undefined ? patch : { ...patch, name: named(patch.name) })
    emit({ type: 'pins-changed', chatId: pin.chatId })
  },
  delete: async (id) => {
    const pin = await store.deletePin(id)
    emit({ type: 'pins-changed', chatId: pin.chatId })
  },
})
