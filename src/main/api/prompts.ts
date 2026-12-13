import { promptFiles } from '@core/storage/prompt-files'
import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'
import { checkAttachments } from '../attachments'

const named = (name: string): string => name.trim() || 'Untitled'

export const promptsApi = ({ store, chats, documents, emit }: AppContext): ApiGroups['prompts'] => {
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
      // Audio comes transcribed (attachments.transcribe), once, and its transcript is kept with the
      // prompt: transcribing it each run would cost money each time. A prompt has nowhere to keep a
      // page's link, a folder's ticked files or a linked chat yet.
      if (attachment.kind === 'audio' && !attachment.audio)
        throw new Error(`${attachment.name} has to be transcribed before it’s saved with a prompt.`)
      if (attachment.kind === 'page' || attachment.kind === 'folder' || attachment.kind === 'chat')
        throw new Error(`A ${attachment.kind} can’t be saved with a prompt yet.`)
      checkAttachments([attachment])
      await store.addPromptAttachment(promptId, attachment)
    }),
    removeAttachment: changing((id: string) => store.removePromptAttachment(id)),
    describeAttachment: changing(async (id: string) => {
      const gone = new Error('That image is no longer saved with the prompt.')
      const image = await store.getAttachmentData(id)
      if (image?.kind !== 'image') throw gone
      // Logged in Usage with no chat, as a saved prompt's audio is. Removed while it was being
      // described: the description was paid for, but there's nothing to keep it on.
      if (!(await store.setPromptAttachmentText(id, await chats.describeImage('', image)))) throw gone
    }),
    files: async (promptId) => {
      const prompt = await store.getPrompt(promptId)
      if (!prompt) throw new Error('That saved prompt no longer exists.')
      return promptFiles(store, prompt, (name, format, data) => documents.read(name, format, data))
    },
  }
}
