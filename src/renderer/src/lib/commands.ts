import { toast } from 'sonner'
import { useShallow } from 'zustand/react/shallow'
import { isBusy } from '@shared/chat-status'
import {
  CHAT_NUMBERS,
  commandApplies,
  findCommand,
  listedChats,
  type CommandContext,
  type GoToChatId,
  type WindowCommandId,
} from '@shared/commands'
import { chatToMarkdown, lastCodeBlock } from '@shared/markdown'
import { messageText } from '@shared/message-parts'
import { api } from './api'
import { modelName } from './format'
import {
  selectCurrentChat,
  selectCurrentMessages,
  selectCurrentModel,
  selectCurrentProvider,
  useStore,
  type StoreState,
} from './store'

/** What the commands in shared/commands.ts see of the UI's state. */
export function commandContext(s: StoreState): CommandContext {
  const messages = selectCurrentMessages(s)
  const reply = messages.findLast((m) => m.role === 'assistant' && messageText(m))
  const provider = selectCurrentProvider(s)
  return {
    chat: selectCurrentChat(s),
    messages,
    messageSelected: !!s.selectedMessageId,
    busy: !!s.currentChatId && isBusy(s.statuses[s.currentChatId]),
    lastReply: reply ? messageText(reply) : null,
    providerName: provider?.name ?? null,
    modelName: provider ? modelName(provider.models, selectCurrentModel(s)) : null,
    expanded: s.expanded,
    pinned: s.pinned,
    sidebarHidden: s.sidebarHidden,
    chats: s.chats,
    nextUnreadChatId: s.chats.find((c) => c.id !== s.currentChatId && s.statuses[c.id]?.type === 'unread')?.id ?? null,
    runningChats: Object.values(s.statuses).filter(isBusy).length,
    deletedChat: s.deletedChat,
    providers: s.providers,
    appearance: s.settings?.appearance ?? 'system',
    editor: s.settings?.editor ?? 'default',
  }
}

/** Puts text on the clipboard and says so. */
const copy = (text: string, done: string): void =>
  void api.clipboard.write(text).then(
    () => toast(done),
    (error: Error) => toast.error(error.message),
  )

/** The command context, kept current, for components that list commands. */
export const useCommandContext = (): CommandContext => useStore(useShallow(commandContext))

/** How the UI runs each 'window' command. Typecheck fails if one is missing. */
const HANDLERS: Record<WindowCommandId, (ctx: CommandContext) => void> = {
  'open-palette': () => useStore.getState().togglePalette(),
  'choose-provider': () => useStore.getState().openPalette('provider'),
  'choose-model': () => useStore.getState().openPalette('model'),
  'new-chat': () => void useStore.getState().openChat(null),
  'open-chat': () => useStore.getState().openPalette('chat'),
  'cycle-chats': () => useStore.getState().cycleChats(1),
  'cycle-chats-back': () => useStore.getState().cycleChats(-1),
  ...(Object.fromEntries(
    CHAT_NUMBERS.map((n) => [
      `go-to-chat-${n}`,
      (ctx: CommandContext) => void useStore.getState().openChat(listedChats(ctx)[n - 1]!.id),
    ]),
  ) as Record<GoToChatId, (ctx: CommandContext) => void>),
  'next-unread-chat': (ctx) => void useStore.getState().openChat(ctx.nextUnreadChatId),
  'running-chats': () => useStore.getState().openPalette('running'),
  'reopen-deleted-chat': (ctx) => void useStore.getState().restoreChat(ctx.deletedChat!, true),
  'toggle-sidebar': () => useStore.setState((s) => ({ sidebarHidden: !s.sidebarHidden })),
  'open-settings': () => useStore.setState({ view: 'settings', palette: null, addingKey: false }),
  'show-shortcuts': () => useStore.getState().openPalette('shortcuts'),
  'choose-appearance': () => useStore.getState().openPalette('appearance'),
  'add-api-key': () => useStore.setState({ view: 'settings', palette: null, addingKey: true }),
  'connect-claude-code': () =>
    void toast.promise(
      api.providers.connect('claude-code').then((problem) => {
        if (problem) throw new Error(problem)
      }),
      { loading: 'Connecting Claude Code…', success: 'Claude Code connected.', error: (error: Error) => error.message },
    ),
  'refresh-models': () =>
    void toast.promise(api.providers.refreshModels(), {
      loading: 'Refreshing models…',
      success: 'Models refreshed.',
      error: (error: Error) => error.message,
    }),
  'paste-last-reply': (ctx) => void api.window.pasteBack(ctx.lastReply!),
  'copy-last-reply': (ctx) => copy(ctx.lastReply!, 'Reply copied.'),
  'copy-last-code-block': (ctx) => copy(lastCodeBlock(ctx.lastReply!)!, 'Code copied.'),
  'copy-chat-markdown': (ctx) => {
    const models = useStore.getState().providers.flatMap((p) => p.models)
    copy(
      chatToMarkdown(ctx.chat!, ctx.messages, (ref) => modelName(models, ref)),
      'Chat copied as Markdown.',
    )
  },
  'export-chat': (ctx) =>
    void api.chats.export(ctx.chat!.id).then(
      (name) => name && toast(`Saved ${name}.`),
      (error: Error) => toast.error(error.message),
    ),
  'open-in-editor': (ctx) =>
    void api.chats.openInEditor(ctx.chat!.id).then(
      (error) => error && toast.error(error),
      (error: Error) => toast.error(error.message),
    ),
  'regenerate-reply': (ctx) => void api.messages.regenerate(ctx.chat!.id),
  'continue-reply': (ctx) => void api.messages.continueReply(ctx.chat!.id),
  'edit-last-message': () => useStore.setState({ view: 'chat', editLastRequested: true }),
  'select-previous-message': () => useStore.getState().selectMessage(-1),
  'select-next-message': () => useStore.getState().selectMessage(1),
  'find-in-chat': () => useStore.getState().openFind(),
  'rename-chat': () => useStore.getState().openPalette('rename'),
  'archive-chat': (ctx) => useStore.getState().archive(ctx.chat!),
  'unarchive-chat': (ctx) => void api.chats.unarchive(ctx.chat!.id),
  'delete-chat': (ctx) => useStore.getState().deleteChat(ctx.chat!),
  'copy-summary': (ctx) =>
    void toast.promise(
      api.messages.summarise(ctx.chat!.id).then((summary) => api.clipboard.write(summary)),
      {
        loading: 'Summarising the chat…',
        success: 'Summary copied.',
        error: (error: Error) => error.message,
      },
    ),
  'compact-chat': (ctx) => void api.messages.compact(ctx.chat!.id).catch((error: Error) => toast.error(error.message)),
  'stop-reply': (ctx) => void api.messages.stop(ctx.chat!.id),
}

/**
 * Runs a command if it applies right now: a 'window' one here, a 'main' one in main. Returns
 * whether it ran. The `!`s in HANDLERS are safe because each command's `when` checks what its
 * handler needs.
 */
export function runCommand(id: string): boolean {
  const command = findCommand(id)
  const ctx = commandContext(useStore.getState())
  if (!command || !commandApplies(command, ctx)) return false
  if (command.runsIn === 'window') HANDLERS[command.id as WindowCommandId](ctx)
  else void api.commands.run(command.id)
  return true
}

/** Runs the commands main sends, e.g. from a global shortcut. Call before the store's init. */
export const listenForCommands = (): (() => void) =>
  api.onEvent((event) => {
    if (event.type === 'run-command') runCommand(event.id)
  })
