import type { ApiGroups } from '@shared/api'
import { SELECTION_ACTIONS } from '@shared/selection-actions'
import type { AppContext } from '../app-context'

export const quickApi = ({ quick }: AppContext): ApiGroups['quick'] => ({
  ask: (question, start) => {
    if (!question.trim()) throw new Error('Type a question first.')
    return quick.ask(question, start)
  },
  act: (text, choice, start) => {
    if (choice.kind === 'action' && !SELECTION_ACTIONS.some((a) => a.id === choice.action)) {
      throw new Error(`Unknown action ${choice.action}`)
    }
    return quick.act(text, choice, start)
  },
})
