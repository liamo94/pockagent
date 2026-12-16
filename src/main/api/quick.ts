import type { ApiGroups } from '@shared/api'
import { SELECTION_ACTIONS } from '@shared/selection-actions'
import type { AppContext } from '../app-context'
import { checkAttachments } from '../attachments'

export const quickApi = ({ quick }: AppContext): ApiGroups['quick'] => ({
  ask: (question, start, files = []) => {
    if (!question.trim()) throw new Error('Type a question first.')
    checkAttachments(files)
    return quick.ask(question, start, files)
  },
  act: (text, choice, start) => {
    if (choice.kind === 'action' && !SELECTION_ACTIONS.some((a) => a.id === choice.action)) {
      throw new Error(`Unknown action ${choice.action}`)
    }
    return quick.act(text, choice, start)
  },
  followUp: (chatId, question, model) => quick.followUp(chatId, question, model),
  task: (text, start, files = [], format = null) => {
    checkAttachments(files)
    return quick.task(text, start, files, format)
  },
})
