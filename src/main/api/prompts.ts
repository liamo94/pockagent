import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'
import { checkAttachments } from '../attachments'

const named = (name: string): string => name.trim() || 'Untitled'

export const promptsApi = ({ store, emit }: AppContext): ApiGroups['prompts'] => {
  /** Runs a change, then tells the UI to reload the prompts. */
  const changing =
    <A extends unknown[], R>(change: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      const result = await change(...args)
      emit({ type: 'prompts-changed' })
      return result
    }
  return {
    list: () => store.listPrompts(),
    create: changing((name: string) => store.createPrompt(named(name))),
    update: changing(async (id: string, patch) => {
      await store.updatePrompt(id, patch.name === undefined ? patch : { ...patch, name: named(patch.name) })
    }),
    delete: changing((id: string) => store.deletePrompt(id)),
    addAttachment: changing(async (promptId: string, attachment) => {
      checkAttachments([attachment])
      await store.addPromptAttachment(promptId, attachment)
    }),
    removeAttachment: changing((id: string) => store.removePromptAttachment(id)),
    files: async (promptId) => {
      const prompt = (await store.listPrompts()).find((p) => p.id === promptId)
      if (!prompt) throw new Error('That saved prompt no longer exists.')
      return Promise.all(
        prompt.attachments.map(async (a) => {
          const found = await store.getAttachmentData(a.id)
          if (!found) throw new Error(`${a.name} is no longer saved.`)
          return { kind: a.kind, name: a.name, mediaType: found.mediaType, data: found.data }
        }),
      )
    },
  }
}
