import { toast } from 'sonner'
import { useShallow } from 'zustand/react/shallow'
import { messageText } from '@shared/message-parts'
import { chatLink } from '@shared/deep-link'
import { commandContext, currentFilesFolder, currentModel } from '@shared/command-context'
import {
  CHAT_NUMBERS,
  commandApplies,
  nextHarnessMode,
  findCommand,
  bookmarkedChatsOf,
  starredModel,
  type CommandContext,
  type CommandId,
  type GoToChatId,
  type StarredModelId,
  type WindowCommandId,
} from '@shared/commands'
import { chatToMarkdown, lastCodeBlock } from '@shared/markdown'
import { markdownToHtml } from '@shared/formatted'
import { markdownToPlainText } from '@shared/plain-text'
import { nextTextSize } from '@shared/appearance'
import { formatTokens, listOf } from '@shared/format'
import { folderName } from '@shared/folders'
import { projectOf } from '@shared/projects'
import { spendingToast } from '@shared/spending'
import type { TextSwitch } from '@shared/pdf'
import type { AttachmentMeta, Chat, Message, ModelInfo } from '@shared/types'
import { api, reportErrors } from './api'
import { startReply } from './past-limit'
import { attachClipboard, attachScreenshot, chooseFiles, stopWaiting } from './attach'
import { attachFromApp, takeFromApp } from './came-from'
import { chooseFolder } from './folders'
import { formatShortcut, modelName, sameModel } from './format'
import { restoreSecrets } from './secrets'
import { setStarred, toggleStar } from './starred'
import { bookmarksHint, composerModelMenu, readAloud, revokeUrls, useStore } from './store'
import { VOICE_EVENT } from './voice'
import { newLinkedChat } from './link-chat'
import { stopChatWait } from './chat-wait'
import { exportEverything, pickImport } from './data'
import { makeProject, openProjectSettings, toggleProjectWorktrees } from './projects'
import { pullFolder, updateFolderBranch } from './git'

/** Bookmarks a message, or takes its bookmark off (11.12), saying which. */
export function toggleBookmark(message: Message): void {
  const on = !message.bookmarked
  api.bookmarks.set({ kind: 'message', id: message.id }, on).then(
    () => toast(on ? `Bookmarked.${bookmarksHint()}` : 'Bookmark removed.'),
    (error: Error) => toast.error(error.message),
  )
}

/** Bookmarks an image in a sent message on its own, or takes its bookmark off (11.12). */
export function toggleImageBookmark(image: AttachmentMeta): void {
  const on = !image.bookmarked
  api.bookmarks.set({ kind: 'image', id: image.id }, on).then(
    () => toast(on ? `Image bookmarked.${bookmarksHint()}` : 'Bookmark removed.'),
    (error: Error) => toast.error(error.message),
  )
}

/** A copy that failed says so, with Try again (Liam's list: an error says what to do next). */
const copyFailed = (error: Error, again: () => void): void =>
  void toast.error(error.message, { action: { label: 'Try again', onClick: again } })

/** Puts text on the clipboard and says so, e.g. "Reply copied." */
export const copyText = (text: string, done: string): void =>
  void api.clipboard.write(text).then(
    () => toast(done),
    (error: Error) => copyFailed(error, () => copyText(text, done)),
  )

/**
 * A reply going back where its secrets came from gets them back: a key masked as `[OpenAI key]`
 * when you sent it is pasted as the key itself (lib/secrets.ts).
 */
const unmasked = (text: string): string => restoreSecrets(useStore.getState().currentChatId, text)

/** Pastes text into the app you came from (⌘V there), hiding the window. */
export const pasteBack = (text: string): void => reportErrors(api.window.pasteBack(unmasked(text)))

/**
 * Copies a reply both as its Markdown and as formatted text (shared/formatted.ts): the app it's
 * pasted into picks, so Mail gets the formatting and an editor the Markdown.
 */
export const copyReply = (markdown: string, done = 'Reply copied.'): void =>
  void api.clipboard.write(markdown, markdownToHtml(markdown)).then(
    () => toast(done),
    (error: Error) => copyFailed(error, () => copyReply(markdown, done)),
  )

/** Pastes a reply into the app you came from, as Markdown and formatted text, for it to pick. */
export const pasteReply = (markdown: string): void => {
  const restored = unmasked(markdown)
  reportErrors(api.window.pasteBack(restored, markdownToHtml(restored)))
}

/**
 * Deletes the version of a message on screen and what's below it (6.28), showing the one before
 * it, with Undo in the toast to put it back.
 */
export const deleteVersion = (message: Pick<Message, 'id' | 'chatId'>): void =>
  reportErrors(
    api.messages.deleteVersion(message.chatId, message.id).then(({ deleted, below }) => {
      const said = below
        ? `Deleted this version and ${below === 1 ? 'the message' : `${below} messages`} below it.`
        : 'Deleted this version.'
      toast(said, {
        action: {
          label: 'Undo',
          onClick: () => reportErrors(api.messages.restoreVersion(message.chatId, deleted)),
        },
      })
      useStore.getState().focusComposer()
    }),
  )

/**
 * Sends a PDF already in the chat as its text from now on, or as the file again (6.22), saying
 * what that does to each request (`change`, worked out for text: textSwitch in shared/pdf.ts), with
 * Undo in the toast to switch it back.
 */
export const sendPdfAsText = (pdf: Pick<AttachmentMeta, 'id' | 'name'>, asText: boolean, change: TextSwitch): void =>
  reportErrors(
    api.attachments.sendPdfAsText(pdf.id, asText).then(() => {
      const others = change.inPlace.length
        ? `, and ${listOf(change.inPlace)} ${asText ? 'as the file in its place' : 'as text again'}`
        : ''
      const tokens =
        change.saves > 0 ? ` About ${formatTokens(change.saves)} tokens ${asText ? 'less' : 'more'} a reply.` : ''
      const scan = asText && change.noText ? ' It has no text, so the model reads nothing of it.' : ''
      toast(`${pdf.name} goes as ${asText ? 'text' : 'the file'} from now on${others}.${tokens}${scan}`, {
        description: 'The next reply writes the chat to the cache again.',
        action: { label: 'Undo', onClick: () => reportErrors(api.attachments.sendPdfAsText(pdf.id, !asText)) },
      })
    }),
  )

/**
 * Sends a Word or PowerPoint file already in the chat with or without its pictures from now on
 * (8.10), with Undo in the toast to switch it back.
 */
export const sendPictures = (file: Pick<AttachmentMeta, 'id' | 'name'>, send: boolean): void =>
  reportErrors(
    api.attachments.sendPictures(file.id, send).then(() =>
      toast(`${file.name} goes ${send ? 'with' : 'without'} its pictures from now on.`, {
        description: 'The next reply writes the chat to the cache again.',
        action: { label: 'Undo', onClick: () => reportErrors(api.attachments.sendPictures(file.id, !send)) },
      }),
    ),
  )

/**
 * Sends a long document already in the chat whole from now on, or has it searched again (9.18),
 * with Undo in the toast to switch it back.
 */
export const sendWhole = (file: Pick<AttachmentMeta, 'id' | 'name'>, whole: boolean): void =>
  reportErrors(
    api.attachments.sendWhole(file.id, whole).then(() =>
      toast(whole ? `All of ${file.name} goes from now on.` : `${file.name} is searched from now on.`, {
        description: 'The next reply writes the chat to the cache again.',
        action: { label: 'Undo', onClick: () => reportErrors(api.attachments.sendWhole(file.id, !whole)) },
      }),
    ),
  )

/** Has an image already in the chat described for models that can't see (6.29), and says so. */
export const describeSentImage = (image: Pick<AttachmentMeta, 'id' | 'name'>): void => {
  const describing = toast.loading(`Describing ${image.name}…`)
  api.attachments.describeSentImage(image.id).then(
    () => toast(`Described ${image.name}. Models that can’t see read that in its place.`, { id: describing }),
    (error: Error) => toast.error(error.message, { id: describing }),
  )
}

/** The folder whose branch the git commands mean: the open chat's own worktree, else its folder. */
const branchFolder = (): string => currentFilesFolder(useStore.getState())!

/** The command context, kept current, for components that list commands. */
export const useCommandContext = (): CommandContext => useStore(useShallow(commandContext))

/** A command's shortcut in the window for a button's label, like " (⌘N)", or '' if it has none. */
export function useShortcutHint(id: CommandId): string {
  const keys = useStore((s) => s.settings?.windowShortcuts[id])
  return keys ? ` (${formatShortcut(keys)})` : ''
}

/** Switches the chat to `model` with a toast naming it, as ⌃⌘M and ⌥⌘1 to ⌥⌘9 do. */
function switchModel(model: ModelInfo | null): void {
  if (!model) return
  const ref = { providerId: model.providerId, modelId: model.modelId }
  reportErrors(
    useStore
      .getState()
      .setModel(ref)
      .then(() => void toast(`Switched to ${model.name}.`)),
  )
}

/**
 * ⌥⌘n: the chat to the `n`th starred model. One whose key or app isn't connected says so and offers
 * to unstar it, the one place you can once its rows are gone from the pickers.
 */
function switchToStarred(ctx: CommandContext, n: number): void {
  const ref = ctx.starred[n - 1]
  const model = starredModel(ctx, n)
  if (!ref) return
  if (!model)
    return void toast(`${modelName(ctx.models, ref)} isn’t connected now.`, {
      action: { label: 'Unstar', onClick: () => toggleStar(ref) },
    })
  if (sameModel(model, currentModel(useStore.getState()))) return void toast(`Already on ${model.name}.`)
  switchModel(model)
}

/**
 * Empties the composer on screen: its text and chips. Audio still being transcribed stops, as ×
 * on its chip stops it (7.22).
 */
export function clearComposer(): void {
  const { currentChatId, drafts, updateDraft } = useStore.getState()
  const attachments = drafts[currentChatId ?? '']?.attachments ?? []
  revokeUrls(attachments)
  stopWaiting(attachments.map((p) => p.key))
  updateDraft(currentChatId, () => ({ text: '', attachments: [] }))
}

/**
 * Starts over (/clear, as in Claude Code and Codex): a new chat in the same place, with nothing in
 * the context. It starts as ⌘N's does, saved once you send, with the chat's project, model,
 * thinking level, mode and persona. One a new chat's draft can't be is saved now
 * (ChatService.startOver): its own worktree, which goes to the new chat, or none where the project
 * gives one, its memory switched off, or tags. The old chat stays in the list, unless it's
 * temporary.
 */
export async function startOver(chat: Chat): Promise<void> {
  const state = useStore.getState()
  const ownByDefault = !!projectOf(chat.folder, state.projects)?.worktrees.own
  // A made worktree goes to the new chat, which a draft can't take, even where the project gives
  // each chat one: the draft would make a new one without the work.
  const made = !!chat.worktree && chat.worktree !== 'new'
  const saved = made || !!chat.worktree !== ownByDefault || !chat.usesMemory || chat.tags.length > 0
  if (saved) await state.openChat((await api.chats.startOver(chat.id)).id)
  else {
    await state.openChat(null)
    // After opening it: a new chat starts as an ordinary one, and this one may be temporary.
    useStore.setState({
      draftModel: chat.model,
      draftPreviousModel: null,
      draftReasoning: chat.reasoning,
      draftPersonaId: chat.personaId,
      draftSystemPrompt: chat.systemPrompt,
      draftFolder: chat.folder,
      draftWebSearch: chat.webSearch,
      draftTools: chat.tools,
      draftMcpOff: chat.mcpOff,
      draftWorksInFolder: chat.worksInFolder,
      draftHarnessMode: chat.harnessMode,
      draftTemporary: chat.temporary,
    })
  }
  toast(chat.temporary ? 'Started over in a new temporary chat.' : 'Started over in a new chat.', {
    ...(!chat.temporary && { action: { label: 'Back', onClick: () => void useStore.getState().openChat(chat.id) } }),
  })
}

/** How the UI runs each 'window' command. Typecheck fails if one is missing. */
const HANDLERS: Record<WindowCommandId, (ctx: CommandContext) => void> = {
  'open-palette': () => useStore.getState().togglePalette(),
  'choose-provider': () => useStore.getState().openPalette('provider'),
  // The menu beside the composer (Liam), or ⌘K's list where no composer shows.
  'choose-model': () => {
    const menu = composerModelMenu()
    if (menu) menu()
    else useStore.getState().openPalette('model')
  },
  'stop-side-by-side': () => useStore.getState().setAlongside(null),
  'toggle-recording': (ctx) => reportErrors(api.settings.update({ recordRequests: !ctx.recording })),
  'edit-queued-message': () => {
    const { currentChatId, unqueueMessage } = useStore.getState()
    if (currentChatId) unqueueMessage(currentChatId)
  },
  'jump-to-latest': () => useStore.getState().jumpToLatest(),
  'message-actions': () => useStore.getState().openPalette('message'),
  'previous-model': ({ previousModel }) => switchModel(previousModel),
  ...(Object.fromEntries(
    CHAT_NUMBERS.map((n) => [`starred-model-${n}`, (ctx: CommandContext) => switchToStarred(ctx, n)]),
  ) as Record<StarredModelId, (ctx: CommandContext) => void>),
  'choose-thinking': () => useStore.getState().openPalette('thinking'),
  'choose-persona': () => useStore.getState().openPalette('persona'),
  remember: () => useStore.getState().setRemembering(''),
  'background-task': () => useStore.getState().openPalette('task'),
  'toggle-chat-memory': (ctx) => ctx.chat && reportErrors(useStore.getState().setUsesMemory(!ctx.chat.usesMemory)),
  'toggle-web-search': (ctx) =>
    ctx.webSearch !== null && reportErrors(useStore.getState().setWebSearch(!ctx.webSearch)),
  // The selected message, else the last.
  'fork-chat': (ctx) => {
    const { selectedMessageId } = useStore.getState()
    const message = ctx.messages.find((m) => m.id === selectedMessageId) ?? ctx.messages.at(-1)
    if (message) reportErrors(useStore.getState().forkFrom(message))
  },
  'move-to-new-chat': () => reportErrors(useStore.getState().moveToNewChat()),
  'pin-note': (ctx) => ctx.chat && useStore.getState().setPinEditor({ chatId: ctx.chat.id, pinId: null }),
  'show-pins': () => useStore.getState().openPalette('pins'),
  'clipboard-history': () => useStore.getState().openPalette('clipboard-history'),
  'new-chat': () => void useStore.getState().openChat(null),
  'open-chat': () => useStore.getState().openPalette('chat'),
  'cycle-chats': () => useStore.getState().cycleChats(1),
  'cycle-chats-back': () => useStore.getState().cycleChats(-1),
  'next-chat': (ctx) => void useStore.getState().openChat(ctx.chatBelow, 'step'),
  'previous-chat': (ctx) => void useStore.getState().openChat(ctx.chatAbove, 'step'),
  ...(Object.fromEntries(
    CHAT_NUMBERS.map((n) => [
      `go-to-chat-${n}`,
      (ctx: CommandContext) => void useStore.getState().openChat(bookmarkedChatsOf(ctx)[n - 1]!.id),
    ]),
  ) as Record<GoToChatId, (ctx: CommandContext) => void>),
  'next-unread-chat': (ctx) => void useStore.getState().openChat(ctx.nextUnreadChatId),
  'running-chats': () => useStore.getState().openPalette('running'),
  'reopen-deleted-chat': (ctx) => reportErrors(useStore.getState().restoreChat(ctx.deletedChat!, true)),
  'toggle-sidebar': () => useStore.getState().toggleSidebar(),
  'open-settings': (ctx) =>
    ctx.view === 'settings' ? useStore.getState().setView('chat') : useStore.getState().openSettings(),
  // A view over the chat closes first; then Back goes through the chats you've opened (11.9).
  'back-to-chat': (ctx) =>
    ctx.view === 'chat' ? useStore.getState().goThroughHistory(-1) : useStore.getState().setView('chat'),
  'go-forward': () => useStore.getState().goThroughHistory(1),
  'open-inspector': () => inspect(),
  'open-usage': () => {
    // The dashboard needs the room, like the inspector.
    if (!useStore.getState().expanded) runCommand('toggle-expanded')
    useStore.getState().openUsage()
  },
  // This chat's runs when one is open; × on its filter shows every chat's.
  'open-tool-log': (ctx) => {
    if (ctx.chat) useStore.getState().openToolLog({ chatId: ctx.chat.id })
    else useStore.setState({ view: 'tool-log', palette: null })
  },
  'show-shortcuts': () => useStore.getState().openPalette('shortcuts'),
  'show-welcome': () => useStore.getState().setWelcome('connect'),
  'chat-info': () => useStore.getState().openPalette('info'),
  'edit-system-prompt': () => useStore.getState().setSystemPromptOpen(true),
  'show-recovery-code': () => useStore.getState().setRecoveryCodeOpen('show'),
  'new-recovery-code': () => useStore.getState().setRecoveryCodeOpen('new'),
  'toggle-local-only': (ctx) =>
    reportErrors(
      api.settings
        .update({ localOnly: !ctx.localOnly })
        .then((s) =>
          toast(
            s.localOnly
              ? 'Local only is on: only models on this Mac, and nothing over the internet.'
              : 'Local only is off.',
          ),
        ),
    ),
  'attach-clipboard': () => reportErrors(attachClipboard(useStore.getState().currentChatId)),
  'attach-file': () => reportErrors(chooseFiles()),
  'attach-screenshot': () => reportErrors(attachScreenshot()),
  'attach-page': () => useStore.getState().openPalette('link'),
  'attach-folder': () => reportErrors(chooseFolder()),
  'attach-came-from': () => {
    const { cameFrom, currentChatId } = useStore.getState()
    if (cameFrom) reportErrors(takeFromApp(cameFrom, currentChatId))
  },
  'tell-came-from': () => {
    const { cameFrom, currentChatId, setCameFrom, focusComposer } = useStore.getState()
    if (!cameFrom) return
    setCameFrom(null)
    reportErrors(attachFromApp(cameFrom, currentChatId))
    focusComposer()
  },
  'link-folder': () => useStore.getState().openPalette('folder'),
  'link-code': () => useStore.getState().setLinkCodeOpen(true),
  'link-chat': () => useStore.getState().openPalette('link-chat'),
  'new-linked-chat': () => reportErrors(newLinkedChat()),
  'linked-from': () => useStore.getState().openPalette('linked-from'),
  'open-started-from': (ctx) => void useStore.getState().openChat(ctx.chat!.startedFrom!),
  'unlink-folder': () => reportErrors(useStore.getState().setFolder(null)),
  'open-folder-in': () => useStore.getState().openPalette('open-in'),
  'copy-folder-path': (ctx) => copyText(ctx.folder!, 'Project path copied.'),
  'open-on-github': () => useStore.getState().openPalette('github'),
  'switch-branch': () => useStore.getState().openPalette('branches'),
  branches: () => useStore.getState().openPalette('all-branches'),
  worktrees: () => useStore.getState().openPalette('worktrees'),
  // Where the chat's files are, as the branch chip has it: its own worktree's branch, not the
  // folder's checkout, which may be on another branch altogether.
  'pull-branch': () => void pullFolder(branchFolder()),
  'update-branch': () => void updateFolderBranch(branchFolder()),
  // Asked again rather than read off the chip, which may still be another folder's.
  'copy-branch-name': () => {
    const folder = branchFolder()
    void api.folders.branch(folder).then((status) => {
      if (status?.branch) copyText(status.branch, `Copied ${status.branch}.`)
      else toast.error(status ? 'The repo isn’t on a branch.' : `${folderName(folder)} isn’t in a git repo.`)
    })
  },
  'find-file': () => useStore.getState().openPalette('files'),
  // Linked as Link folder… links a new chat, so a project's defaults come too.
  'new-chat-in-folder': (ctx) => reportErrors(useStore.getState().newChatInFolder(ctx.folder!)),
  'make-project': (ctx) => reportErrors(makeProject(ctx.folder)),
  'project-settings': (ctx) =>
    reportErrors(openProjectSettings(ctx.folder, projectOf(ctx.folder, useStore.getState().projects))),
  'project-worktrees': (ctx) => reportErrors(toggleProjectWorktrees(ctx.folder)),
  'new-chat-in-project': () => useStore.getState().openPalette('projects'),
  'chats-in-folder': () => useStore.getState().openPalette('folder-chats'),
  'continue-on': () => useStore.getState().openPalette('continue'),
  'choose-shape': () => useStore.getState().openPalette('shape'),
  'run-prompt': () => useStore.getState().openPalette('prompt'),
  'choose-appearance': () => useStore.getState().openPalette('appearance'),
  'choose-theme': () => useStore.getState().openPalette('theme'),
  'text-bigger': () => stepTextSize(1),
  'text-smaller': () => stepTextSize(-1),
  'text-reset': () => stepTextSize(0),
  'choose-message-font': () => useStore.getState().openPalette('message-font'),
  'choose-density': () => useStore.getState().openPalette('density'),
  'choose-chat-tools': () => useStore.getState().openPalette('chat-tools'),
  'choose-model-tools': () => useStore.getState().openPalette('model-tools'),
  'choose-window-size': () => useStore.getState().openPalette('window-size'),
  'choose-window-place': () => useStore.getState().openPalette('window-place'),
  'choose-window-opens': () => useStore.getState().openPalette('window-opens'),
  'add-api-key': () => useStore.getState().openSettings(true),
  'connect-claude-code': () =>
    void toast.promise(
      api.providers.connect('claude-code').then((problem) => {
        if (problem) throw new Error(problem)
      }),
      { loading: 'Connecting Claude Code…', success: 'Claude Code connected.', error: (error: Error) => error.message },
    ),
  'clear-starred-models': () => setStarred([], 'Starred models cleared.'),
  'refresh-models': () =>
    void toast.promise(api.providers.refreshModels(), {
      loading: 'Refreshing models…',
      success: 'Models refreshed.',
      error: (error: Error) => error.message,
    }),
  // A structured reply's JSON goes as it is, not as Markdown turned formatted.
  'paste-last-reply': (ctx) => (ctx.lastReplyCard === null ? pasteReply(ctx.lastReply!) : pasteBack(ctx.lastReply!)),
  'paste-last-reply-markdown': (ctx) => pasteBack(ctx.lastReply!),
  'paste-last-reply-plain': (ctx) => pasteBack(ctx.lastReplyCard ?? markdownToPlainText(ctx.lastReply!)),
  'paste-last-code-block': (ctx) => pasteBack(lastCodeBlock(ctx.lastReply!)!),
  'copy-last-reply': (ctx) =>
    ctx.lastReplyCard === null ? copyReply(ctx.lastReply!) : copyText(ctx.lastReply!, 'Reply copied as JSON.'),
  // With your own dictation (12.25), macOS Dictation in the composer; else pockagent's mic.
  'voice-input': () => {
    const state = useStore.getState()
    if (!state.settings?.dictationApp) return void window.dispatchEvent(new Event(VOICE_EVENT))
    state.focusComposer()
    reportErrors(api.voice.startSystemDictation())
  },
  'read-aloud': (ctx) => {
    const reply = ctx.messages.findLast((m) => m.role === 'assistant')
    if (reply) readAloud(reply.id, messageText(reply))
  },
  'copy-last-reply-markdown': (ctx) => copyText(ctx.lastReply!, 'Reply copied as Markdown.'),
  'copy-last-reply-plain': (ctx) =>
    copyText(ctx.lastReplyCard ?? markdownToPlainText(ctx.lastReply!), 'Reply copied as plain text.'),
  'copy-last-code-block': (ctx) => copyText(lastCodeBlock(ctx.lastReply!)!, 'Code copied.'),
  // A pockagent:// link that opens this chat, for notes, other apps or Shortcuts (10.5).
  'copy-chat-link': (ctx) => copyText(chatLink(ctx.chat!.id), 'Link copied: it opens this chat.'),
  'copy-chat-markdown': (ctx) => {
    const models = useStore.getState().models
    copyText(
      chatToMarkdown(ctx.chat!, ctx.messages, (ref) => modelName(models, ref)),
      'Chat copied as Markdown.',
    )
  },
  'export-chat': () => useStore.getState().openPalette('export'),
  'open-in-editor': (ctx) =>
    void api.chats.openInEditor(ctx.chat!.id).then(
      (error) => error && toast.error(error),
      (error: Error) => toast.error(error.message),
    ),
  'regenerate-reply': (ctx) => startReply(() => api.messages.regenerate(ctx.chat!.id), ctx.chat!.id),
  'continue-reply': (ctx) => startReply(() => api.messages.continueReply(ctx.chat!.id), ctx.chat!.id),
  'rerun-with-model': () => useStore.getState().openPalette('rerun'),
  'side-by-side': () => useStore.getState().openPalette('alongside'),
  'previous-branch': (ctx) => reportErrors(api.messages.switchBranch(ctx.chat!.id, ctx.branched!.id, -1)),
  'next-branch': (ctx) => reportErrors(api.messages.switchBranch(ctx.chat!.id, ctx.branched!.id, 1)),
  'delete-version': (ctx) => deleteVersion(ctx.branched!),
  'edit-last-message': (ctx) =>
    useStore.getState().setEditRequested(ctx.messages.findLast((m) => m.role === 'user')?.id ?? null),
  'select-previous-message': () => useStore.getState().selectMessage(-1),
  'select-next-message': () => useStore.getState().selectMessage(1),
  'find-in-chat': () => useStore.getState().openFind(),
  'search-chats': () => {
    // The sidebar is only in the expanded window.
    if (!useStore.getState().expanded) runCommand('toggle-expanded')
    useStore.getState().searchChats()
  },
  // From Settings and the other views too.
  'focus-composer': (ctx) => {
    const state = useStore.getState()
    if (ctx.view !== 'chat') state.setView('chat')
    requestAnimationFrame(() => useStore.getState().focusComposer())
  },
  'rename-chat': () => useStore.getState().openPalette('rename'),
  'archive-chat': (ctx) => useStore.getState().archive(ctx.chat!),
  'new-temporary-chat': () => useStore.getState().newTemporaryChat(),
  'keep-chat': (ctx) => reportErrors(useStore.getState().keepChat(ctx.chat!)),
  'unarchive-chat': (ctx) => useStore.getState().unarchive(ctx.chat!),
  'snooze-chat': () => useStore.getState().openPalette('snooze'),
  'unsnooze-chat': (ctx) => useStore.getState().snoozeChats([ctx.chat!], null),
  'stop-waiting': (ctx) => stopChatWait(ctx.chat!.id),
  'bookmark-chat': (ctx) => useStore.getState().bookmarkChat(ctx.chat!),
  'remove-chat-bookmark': (ctx) => useStore.getState().unbookmarkChat(ctx.chat!),
  'tag-chat': () => useStore.getState().openPalette('tags'),
  'costly-chats': () => useStore.getState().openPalette('costs'),
  'saved-notes': () => useStore.getState().openPalette('saved'),
  'export-everything': () => exportEverything(),
  'import-chats': () => pickImport(),
  'bookmark-message': (ctx) => toggleBookmark(ctx.bookmarkable!),
  bookmarks: () => useStore.getState().openPalette('bookmarks'),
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
  'compact-chat': (ctx) => reportErrors(api.messages.compact(ctx.chat!.id)),
  'stop-reply': (ctx) => reportErrors(api.messages.stop(ctx.chat!.id)),
  'clear-composer': () => clearComposer(),
  'start-over': (ctx) => reportErrors(startOver(ctx.chat!)),
  'review-changes': (ctx) => useStore.getState().requestChanges({ messageId: ctx.latestChanges!, action: 'review' }),
  'undo-changes': (ctx) => useStore.getState().requestChanges({ messageId: ctx.latestChanges!, action: 'undo' }),
  'mode-ask': () => reportErrors(useStore.getState().setHarnessMode('ask')),
  'mode-edits': () => reportErrors(useStore.getState().setHarnessMode('edits')),
  'mode-plan': () => reportErrors(useStore.getState().setHarnessMode('plan')),
  'mode-full': () => reportErrors(useStore.getState().setHarnessMode('full')),
  'next-mode': (ctx) => {
    const next = nextHarnessMode(ctx)
    if (next) reportErrors(useStore.getState().setHarnessMode(next))
  },
}

/**
 * Runs a command if it applies right now: a 'window' one here, a 'main' one in main. Returns
 * whether it ran. The `!`s in HANDLERS are safe because each command's `when` checks what its
 * handler needs.
 */
export function runCommand(id: CommandId): boolean {
  const command = findCommand(id)
  const ctx = commandContext(useStore.getState())
  // Global-only commands reach into the app you were in (⌃⌥A) or show the window, so not from inside it.
  if (!command || command.inWindow === false || !commandApplies(command, ctx)) return false
  if (command.runsIn === 'window') HANDLERS[command.id as WindowCommandId](ctx)
  else reportErrors(api.commands.run(command.id))
  return true
}

/**
 * Runs a command picked in ⌘K. Choose model stays in ⌘K, on its Model list, rather than opening the
 * composer's menu as ⇧⌘M does.
 */
export function runFromPalette(id: CommandId): boolean {
  if (id !== 'choose-model') return runCommand(id)
  useStore.getState().openPalette('model')
  return true
}

/** Pastes the reply over the text selected in the other app, once: after that, the selection is gone. */
export function replaceSelection(): void {
  if (runCommand('paste-last-reply')) useStore.getState().forgetSelection()
}

/** Opens the inspector at the request behind `messageId`, growing the small window first to make room. */
export function inspect(messageId?: string): void {
  const state = useStore.getState()
  if (!state.expanded) runCommand('toggle-expanded')
  state.openInspector(messageId)
}

/**
 * Runs the commands main sends, e.g. from a global shortcut, and shows its spending warnings with a
 * way to the usage dashboard. Call before the store's init.
 */
export const listenForCommands = (): (() => void) =>
  api.onEvent((event) => {
    // From the menu bar, where you can't see the window, New temporary chat always starts one
    // rather than taking you out of the one you're in, as ⇧⌘N does.
    if (event.type === 'run-command' && event.id === 'new-temporary-chat')
      useStore.getState().newTemporaryChat({ leave: false })
    else if (event.type === 'run-command') runCommand(event.id)
    else if (event.type === 'spending-warning')
      // One line, a pill like the rest (Liam's list); Usage says the limit only warns.
      toast.warning(spendingToast(event.spending), {
        action: { label: 'Open usage', onClick: () => runCommand('open-usage') },
      })
    else if (event.type === 'updated') announceUpdate(event.version, event.from)
  })

/**
 * "Updated to 0.9.1" with What's new (13.4), the first launch on a new version. A launch at login
 * keeps the window hidden, so then it waits for the window to show.
 */
function announceUpdate(version: string, from: string): void {
  const show = (): void =>
    void toast(`Updated to ${version}`, {
      duration: 10_000,
      action: { label: 'What’s new', onClick: () => useStore.getState().showWhatsNew({ version, from }) },
    })
  if (document.visibilityState === 'visible') return show()
  const stop = api.onEvent((event) => {
    if (event.type !== 'window-shown') return
    stop()
    show()
  })
}

/**
 * After a crash (13.9): the app's last time, or the window's just now, which reloaded it. Report a
 * problem opens GitHub's bug form, filled in. Toasts have no close button, so it goes after 20
 * seconds; main keeps the crash until you report it or quit, so Report a problem in the menu bar
 * menu or Settings → About still says so. Like "Updated to", it waits for the window to show.
 */
export function announceCrash(): void {
  void api.problems.crash().then((crash) => {
    if (!crash) return
    const show = (): void =>
      void toast.warning(
        crash.kind === 'app' ? 'pockagent quit unexpectedly last time.' : 'The window crashed and was reloaded.',
        {
          duration: 20_000,
          action: { label: 'Report a problem', onClick: () => void api.problems.report() },
        },
      )
    if (document.visibilityState === 'visible') return show()
    const stop = api.onEvent((event) => {
      if (event.type !== 'window-shown') return
      stop()
      show()
    })
  })
}

/** The small toaster in the top-right corner that says the text size (App.tsx). */
export const TEXT_SIZE_TOASTER = 'text-size'

/**
 * ⌘+, ⌘− and ⌘0 (12.18): a step up or down through the text sizes, or back to 100%, saying the
 * size it's at in a small pill in the corner, gone after a moment (Liam, 18 December). At either
 * end it says so rather than doing nothing.
 */
function stepTextSize(direction: 1 | -1 | 0): void {
  const current = useStore.getState().settings?.textSize ?? 100
  const next = direction === 0 ? 100 : nextTextSize(current, direction)
  if (next === null) {
    toast(direction > 0 ? `Text size ${current}% is the largest.` : `Text size ${current}% is the smallest.`, {
      id: 'text-size',
      toasterId: TEXT_SIZE_TOASTER,
    })
    return
  }
  reportErrors(api.settings.update({ textSize: next }))
  toast(`Text size ${next}%`, { id: 'text-size', toasterId: TEXT_SIZE_TOASTER })
}
