import type { ApiGroups } from '@shared/api'
import { resolveSettings } from '@shared/settings'
import type { AppContext } from '../app-context'

export const toolsApi = ({
  tools,
  approvals,
  store,
  eventKit,
  chatWindow,
  settings,
  applySettings,
  emit,
  dev,
}: AppContext): ApiGroups['tools'] => ({
  list: async () =>
    Promise.all(
      tools.list().map(async ({ name, description, forPeople, needsApproval, server, scopes }) => ({
        name,
        description,
        ...(forPeople && { forPeople }),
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
  macAccess: async () =>
    eventKit ? eventKit.status() : { events: 'restricted' as const, reminders: 'restricted' as const },
  // Turning Calendar or Reminders on in Settings → Tools (9.10): the one place macOS's prompt shows.
  allowMac: async (kind) => {
    if (!eventKit) return 'restricted'
    const access = await chatWindow.whileAsking(() => eventKit.access(kind))
    if (access === 'allowed') {
      const next = settings.update(kind === 'events' ? { macCalendar: true } : { macReminders: true })
      applySettings(next)
      emit({ type: 'settings-changed', settings: resolveSettings(next, dev) })
    }
    return access
  },
})
