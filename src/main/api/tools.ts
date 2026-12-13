import type { ApiGroups } from '@shared/api'
import type { AppContext } from '../app-context'

export const toolsApi = ({ tools, approvals, store }: AppContext): ApiGroups['tools'] => ({
  list: async () =>
    Promise.all(
      tools.list().map(async ({ name, description, needsApproval, server, scopes }) => ({
        name,
        description,
        needsApproval,
        ...(server && { server }),
        // A list that can't be read (no Shortcuts on this Mac) leaves it with none.
        ...(scopes && { scopes: await scopes().catch(() => []) }),
      })),
    ),
  answer: (chatId, toolCallId, answer) => approvals.answer(chatId, toolCallId, answer),
  disallowInChat: async (chatId, name) => {
    const chat = await store.getChat(chatId)
    if (!chat) return
    await store.updateChat(chatId, { allowedTools: chat.allowedTools.filter((tool) => tool !== name) })
  },
  log: (filter) => store.listToolRuns(filter),
})
