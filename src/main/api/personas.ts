import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'
import { platform } from '../platform'

const named = (name: string): string => name.trim() || 'Untitled'

export const personasApi = ({ store, emit }: AppContext): ApiGroups['personas'] => {
  /** Runs a change, then tells the UI to reload the personas. */
  const changing =
    <A extends unknown[], R>(change: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      const result = await change(...args)
      emit({ type: 'personas-changed' })
      return result
    }
  return {
    list: () => store.listPersonas(),
    create: changing((name: string) => store.createPersona(named(name), '')),
    update: changing(async (id: string, patch) => {
      await store.updatePersona(id, patch.name === undefined ? patch : { ...patch, name: named(patch.name) })
    }),
    // Settings' persona for new chats may still name it; a persona that's gone counts as none.
    delete: changing((id: string) => store.deletePersona(id)),
    installedApps: () => platform.installedApps().catch(() => []),
  }
}
