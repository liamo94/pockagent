import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const memoryApi = ({ store, emit, chats }: AppContext): ApiGroups['memory'] => {
  /** Runs a change, then tells the UI to reload your memory, and measures the open chat, which sends it. */
  const changing =
    <A extends unknown[], R>(change: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      const result = await change(...args)
      emit({ type: 'memory-changed' })
      chats.measureViewing()
      return result
    }
  const fact = (text: string): string => {
    const trimmed = text.trim()
    if (!trimmed) throw new Error('A fact needs some text.')
    return trimmed
  }
  return {
    list: () => store.listMemories(),
    add: changing((text: string) => store.addMemory(fact(text))),
    update: changing((id: string, text: string) => store.updateMemory(id, fact(text))),
    delete: changing((id: string) => store.deleteMemory(id)),
  }
}
