import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const toolsApi = ({ tools, approvals, store }: AppContext): ApiGroups['tools'] => ({
  list: async () =>
    tools.list().map(({ name, description, needsApproval, server }) => ({
      name,
      description,
      needsApproval,
      ...(server && { server }),
    })),
  answer: (chatId, toolCallId, answer) => approvals.answer(chatId, toolCallId, answer),
  disallowInChat: async (chatId, name) => {
    const chat = await store.getChat(chatId)
    if (!chat) return
    await store.updateChat(chatId, { allowedTools: chat.allowedTools.filter((tool) => tool !== name) })
  },
  log: (filter) => store.listToolRuns(filter),
})
