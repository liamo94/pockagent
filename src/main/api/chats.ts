import { rmSync } from 'node:fs'
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { app } from 'electron'
import { chatAsMarkdown, writeMarkdownFiles } from '@core/chats/export'
import { chatsOn, moveChats } from '@core/chats/move-chats'
import type { ApiGroups } from '@shared/api'
import { claudeEditsGo, claudeFullOff, listCommands, type ClaudeCodeConnection } from '@core/ai/harness/claude-code/cli'
import { defaultMode } from '@core/ai/harness/work'
import { providerKind } from '@shared/accounts'
import type { HarnessCommand, ModelRef } from '@shared/types'
import { noteAsks } from '@shared/link-project'
import { readFilter } from '@shared/chat-filter'
import { readChatPart } from '@shared/markdown'
import { tagName } from '@shared/tags'
import { snoozeable } from '@shared/snooze'
import { keepChatsFor } from '@shared/settings'
import { harnessModel } from '@shared/needs-harness'
import { projectOf } from '@shared/projects'
import { chatFilesFolder } from '@core/folders/worktrees'
import { preparerFor } from '@core/folders/worktree-setup'
import { switchBack } from '@core/folders/chat-switch'
import { USE_WORKTREE_TOOL, switchActionOf } from '@shared/chat-tools'
import type { AppContext } from '../app-context'
import { mergeActive } from '@shared/merges'
import { MAX_TEXT_BYTES } from '../attachments'
import { openInEditor } from '../editor'

/**
 * Where copies of a chat for other apps go: its copy for "Open chat in editor", and its whole chat
 * for Continue on… (8.8, in HANDOFF). A folder per chat, so two chats with the same title don't
 * collide. Removed with the chat, and every one at launch (clearEditorCopies), so a chat erased
 * another way, a temporary one or by Keep chats, doesn't leave its text there for long.
 */
export const editorCopies = (chatId: string): string => join(app.getPath('temp'), 'pockagent', chatId)

/** The folder in a chat's copies that its handoff goes in, which a new editor copy leaves alone. */
export const HANDOFF = 'handoff'

/**
 * Synchronous, like clearCopies. Not at quit: an app you handed a chat to may not have read it yet.
 */
export const clearEditorCopies = (): void =>
  rmSync(join(app.getPath('temp'), 'pockagent'), { recursive: true, force: true })

/** A tag's name as the UI sent it, tidied (shared/tags.ts): it can't be empty. */
function checkedTag(typed: string): string {
  const name = tagName(typed)
  if (!name) throw new Error('A tag needs a name.')
  return name
}

/**
 * Claude Code's commands by login and folder, for a few minutes: listing them starts `claude`, which
 * takes a second, and the `/` menu asks each time it opens.
 */
const commandLists = new Map<string, { at: number; list: HarnessCommand[] }>()
const COMMANDS_KEPT = 5 * 60_000

/**
 * The mode a chat on `model` that picked none works in, in `folder` (or `chatId`'s own worktree):
 * for the mode button, and for start_chat's card. With no folder, Full access or Ask: plain chat has
 * nothing to edit.
 */
export async function harnessDefaultMode(
  { settings, state, store }: Pick<AppContext, 'settings' | 'state' | 'store'>,
  model: ModelRef,
  folder: string | null,
  chatId: string | null,
): Promise<'ask' | 'edits' | 'full'> {
  const kind = providerKind(model.providerId)
  if (kind === 'codex') return defaultMode(settings.settings.codexEdits, null)
  const connection = kind === 'claude-code' ? state.connection<ClaudeCodeConnection>(model.providerId) : null
  if (!folder) {
    const full = settings.settings.harnessEdits === 'full'
    return full && !(connection && (await claudeFullOff(connection, null))) ? 'full' : 'ask'
  }
  // In its own worktree it reads the settings there, trusted as the folder is, as the runner does.
  const tree = chatId ? (await store.getChat(chatId))?.worktree : null
  const workIn = tree && tree !== 'new' && !tree.removedAt ? tree.path : folder
  // A fork's code (15.11) isn't trusted, so its settings never count.
  const trustFrom = tree && tree !== 'new' && tree.foreign ? null : folder
  // Full access that Claude Code's settings turn off works as they say, as the runner does.
  const edits = settings.settings.harnessEdits
  const off = edits === 'full' && !!connection && (await claudeFullOff(connection, workIn, trustFrom))
  return defaultMode(
    off ? 'claude-code' : edits,
    connection ? () => claudeEditsGo(connection, workIn, trustFrom) : null,
  )
}

/**
 * The chat moves to Claude Code working in its folder, and your last message goes again there (9.17).
 * `asksFirst`: after a link-project note whose reply read outside text (ChatService.regenerate).
 */
async function continueInHarness(
  { store, chats, providers }: Pick<AppContext, 'store' | 'chats' | 'providers'>,
  chatId: string,
  asksFirst: boolean,
): Promise<void> {
  const model = harnessModel(await store.listChats(), await providers.models())
  if (!model) throw new Error('Connect Claude Code or Codex first, in Settings → Providers.')
  const chat = await store.getChat(chatId)
  if (!chat?.folder) throw new Error('Link the chat to a folder first, for Claude Code to work in.')
  await store.updateChat(chatId, {
    model: { providerId: model.providerId, modelId: model.modelId },
    worksInFolder: true,
  })
  await chats.regenerate(chatId, undefined, undefined, false, asksFirst)
}

export const chatsApi = ({
  store,
  chats,
  providers,
  settings,
  chatWindow,
  state,
  worktrees,
  tidy,
  emit,
  merges,
  carryOns,
  snoozes,
}: AppContext): ApiGroups['chats'] => ({
  list: () => store.listChats(),
  create: async (start) => {
    const chosen = start?.model ?? (await providers.defaultModel())
    if (!chosen) throw new Error('Add an API key or connect Claude Code first.')
    const reasoning = start?.reasoning ?? settings.settings.newChatThinking
    const {
      systemPrompt,
      personaId,
      temporary,
      previousModel,
      folder,
      webSearch,
      mcpOff,
      tools,
      worksInFolder,
      harnessMode,
    } = start ?? {}
    // A project that gives its new chats their own worktree (15.1): wanted now, made on its first
    // send, `!` or `@` where a harness works in it, so a chat opened and left makes none.
    const project = folder ? projectOf(folder, await store.listProjects()) : null
    const worktree = project?.worktrees.own && worktrees.canHave(folder!) ? ('new' as const) : undefined
    return store.createChat(chosen, {
      ...(worktree && { worktree }),
      systemPrompt,
      reasoning,
      personaId,
      temporary,
      previousModel,
      folder,
      webSearch,
      mcpOff,
      tools,
      worksInFolder,
      harnessMode,
    })
  },
  keep: (chatId) => store.keepChat(chatId),
  countUnused: async (keep) => {
    const ms = keepChatsFor(keep)
    return ms === null ? 0 : store.countUnusedChats(ms, chats.inUse())
  },
  rename: async (chatId, title) => {
    await store.updateChat(chatId, { title: title.trim() || 'Untitled', titleSource: 'user' })
  },
  setModel: async (chatId, model) => {
    await store.updateChat(chatId, { model })
  },
  countOn: async (providerId) => (await chatsOn(store, providerId)).length,
  moveAll: (from, to) => moveChats(store, from, to),
  setFolder: async (chatId, folder) => {
    const chat = await store.getChat(chatId)
    if (!chat || chat.folder === folder) return
    // Its own worktree follows the project (Worktrees.moveTo), which can remove it: not from under a
    // reply working there, nor while a reply is making it ('new'), which would save the old repo's
    // worktree over the change.
    if (chat.worktree && chats.isRunning(chatId))
      throw new Error('Wait for the reply, or stop it, before changing the project.')
    const worktree = await worktrees.moveTo(chat.worktree, folder)
    await store.updateChat(chatId, { folder, worktree })
  },
  linkText: async (chatId, form) => {
    const chat = await store.getChat(chatId)
    if (!chat) throw new Error('That chat no longer exists.')
    const text =
      form === 'summary'
        ? await chats.summarise(chatId)
        : (await chatAsMarkdown(store, await providers.models(), chatId)).markdown
    // Sending would refuse it, after the chip looked fine; a model with a big room can take more.
    if (Buffer.byteLength(text) > MAX_TEXT_BYTES)
      throw new Error(`“${chat.title}” is too long to send in full. Send its summary instead.`)
    return { title: chat.title, text }
  },
  linkedFrom: (chatId) => store.linkedFrom(chatId),
  // A system prompt you set yourself is no longer the persona's.
  setSystemPrompt: async (chatId, systemPrompt) => {
    await store.updateChat(chatId, { systemPrompt, personaId: null })
  },
  fork: (chatId, messageId) => chats.fork(chatId, messageId),
  moveToNewChat: (chatId) => chats.moveToNewChat(chatId),
  setUsesMemory: async (chatId, usesMemory) => {
    await store.updateChat(chatId, { usesMemory })
  },
  setWebSearch: async (chatId, webSearch) => {
    await store.updateChat(chatId, { webSearch })
  },
  harnessModel: async () => harnessModel(await store.listChats(), await providers.models()),
  continueInClaudeCode: (chatId) => continueInHarness({ store, chats, providers }, chatId, false),
  // After the note's link (shared/link-project.ts): in Claude Code when the chat's model can't change files.
  continueAfterLink: async (chatId, inHarness) => {
    const chat = await store.getChat(chatId)
    if (!chat?.folder) throw new Error('Link the chat to a project first.')
    if (chats.isRunning(chatId)) throw new Error('Wait for the reply, or stop it, first.')
    const asks = noteAsks(await store.listMessages(chatId))
    if (inHarness) return continueInHarness({ store, chats, providers }, chatId, asks)
    // The button said it would carry on working in the project, so its tools go on.
    await store.updateChat(chatId, { worksInFolder: true })
    await chats.regenerate(chatId, undefined, undefined, false, asks)
  },
  startOver: (chatId) => chats.startOver(chatId),
  setWorksInFolder: async (chatId, worksInFolder) => {
    await store.updateChat(chatId, { worksInFolder })
  },
  setHarnessMode: async (chatId, harnessMode) => {
    await store.updateChat(chatId, { harnessMode })
  },
  harnessCommands: async (model, folder) => {
    if (providerKind(model.providerId) !== 'claude-code') return []
    const connection = state.connection<ClaudeCodeConnection>(model.providerId)
    if (!connection) return []
    const key = `${model.providerId}\n${folder}`
    const known = commandLists.get(key)
    if (known && Date.now() - known.at < COMMANDS_KEPT) return known.list
    const list = await listCommands(connection, folder).catch(() => [])
    commandLists.set(key, { at: Date.now(), list })
    return list
  },
  harnessDefaultMode: (model, folder, chatId) => harnessDefaultMode({ settings, state, store }, model, folder, chatId),
  setOwnWorktree: async (chatId, on, force) => {
    const chat = await store.getChat(chatId)
    if (!chat) return
    if (on) {
      if (!chat.folder || !worktrees.canHave(chat.folder))
        throw new Error('Only a chat linked to a project in a git repo can have its own worktree.')
      if (!chat.worktree) await store.updateChat(chatId, { worktree: 'new' })
      return
    }
    if (chat.worktree && chat.worktree !== 'new' && !chat.worktree.removedAt)
      await worktrees.remove(chat.worktree, force)
    // Its session was in the worktree: the next reply starts one in the folder.
    await store.updateChat(chatId, { worktree: null, harnessSession: null })
  },
  switchBack: async (chatId, messageId) => {
    if (chats.isRunning(chatId)) throw new Error('Wait for the reply to end, or stop it first.')
    const chat = await store.getChat(chatId)
    const message = (await store.listMessages(chatId)).find((m) => m.id === messageId)
    const part = message?.parts.findLast(
      (p) => p.type === 'tool' && p.toolName === USE_WORKTREE_TOOL && switchActionOf(p.output)?.action === 'switched',
    )
    const action = part?.type === 'tool' ? switchActionOf(part.output) : null
    const tree = chat?.worktree && chat.worktree !== 'new' && !chat.worktree.removedAt ? chat.worktree : null
    if (!message || !part || !action?.from || !tree) throw new Error('There’s nothing to go back to.')
    // Moved again since: Back would undo a later move, not this one.
    if (tree.branch !== action.branch) throw new Error(`This chat has moved on from ${action.branch} since.`)
    // Leaving would leave a merge waiting on this branch (15.11 review).
    const waiting = merges.list().find((r) => r.chatId === chatId && mergeActive(r))
    if (waiting) throw new Error(`pockagent is waiting to merge #${waiting.pr} from this branch. Cancel that first.`)
    const back = await switchBack(chatId, tree, action.from, {
      chats: () => store.listChats(),
      whileRemoving: (top, remove) => worktrees.whileRemoving(top, remove),
    })
    await store.updateChat(chatId, { worktree: back.worktree })
    // A stash made on the branch it's back on is offered on the chip (15.11 review).
    const kept = back.kept && { ...back.kept, folder: tree.top }
    const parts = message.parts.map((p) =>
      p === part ? { ...part, output: { ...action, action: 'back' as const, from: undefined, kept } } : p,
    )
    emit({ type: 'message-updated', message: await store.updateMessage(messageId, { parts }) })
  },
  // Judged again first: what's there now must be what the note said would go.
  removeKeptWorktree: (chatId) => tidy.removeKept(chatId),
  notNowMerged: async (chatId) => {
    const tree = (await store.getChat(chatId))?.worktree
    if (!tree || tree === 'new' || !tree.pr) return
    await store.updateChat(chatId, { worktree: { ...tree, pr: { ...tree.pr, notNow: true } } })
  },
  checksNotice: async (chatId, change) => {
    if (change !== 'seen' && change !== 'dismissed') return
    const tree = (await store.getChat(chatId))?.worktree
    const notice = tree && tree !== 'new' ? tree.pr?.checksNotice : undefined
    if (!tree || tree === 'new' || !tree.pr || !notice || notice[change]) return
    // Dismissed is seen too: the line and the mark both go.
    const next = { ...notice, seen: true, ...(change === 'dismissed' && { dismissed: true }) }
    await store.updateChat(chatId, { worktree: { ...tree, pr: { ...tree.pr, checksNotice: next } } })
  },
  filesFolder: async (chatId) => {
    const chat = await store.getChat(chatId)
    if (!chat) return null
    return chatFilesFolder(
      chat,
      worktrees,
      (made) => store.updateChat(chatId, { worktree: made }),
      preparerFor(chat, () => store.listProjects()),
    )
  },
  setTool: async (chatId, group, on) => {
    if (group === 'search') return void (await store.updateChat(chatId, { webSearch: on }))
    const chat = await store.getChat(chatId)
    if (!chat) return
    const rest = Object.fromEntries(Object.entries(chat.tools).filter(([g]) => g !== group))
    await store.updateChat(chatId, { tools: on === null ? rest : { ...rest, [group]: on } })
  },
  setMcpOff: async (chatId, serverId, off) => {
    const chat = await store.getChat(chatId)
    if (!chat) return
    const mcpOff = chat.mcpOff.filter((id) => id !== serverId)
    await store.updateChat(chatId, { mcpOff: off ? [...mcpOff, serverId] : mcpOff })
  },
  configure: async (chatId, settings) => {
    await store.updateChat(chatId, settings)
  },
  setReasoning: async (chatId, reasoning) => {
    await store.updateChat(chatId, { reasoning })
  },
  delete: async (chatId) => {
    await chats.deleteChat(chatId)
    // A chat waiting on this one, which it started, hears it was deleted.
    void carryOns.lookAtChats().catch(() => {})
    // The chat's text shouldn't outlive it. Undo doesn't need the copy: opening it again writes a new one.
    await rm(editorCopies(chatId), { recursive: true, force: true })
  },
  restore: async (chatId) => {
    await chats.restoreChat(chatId)
    // A snoozed chat brought back may be due now, or be the next to come back.
    void snoozes.check().catch(() => {})
  },
  // Done: the model's wait to carry on goes too (Liam). A merge still merges.
  archive: async (chatId) => {
    await store.setArchived(chatId, true)
    carryOns.cancel(chatId)
    // A chat waiting on this one, which it started, hears it was marked done.
    void carryOns.lookAtChats().catch(() => {})
    tidy.soon()
  },
  // Not done again: a snooze it had is back, so the timer may need to come sooner.
  unarchive: async (chatId) => {
    await store.setArchived(chatId, false)
    void snoozes.check().catch(() => {})
  },
  setArchived: async (chatIds, archived, at) => {
    await store.setArchivedMany(chatIds, archived, at)
    if (!archived) return void snoozes.check().catch(() => {})
    for (const chatId of chatIds) carryOns.cancel(chatId)
    void carryOns.lookAtChats().catch(() => {})
    tidy.soon()
  },
  snooze: async (chatIds, until, top = true) => {
    if (until !== null && !snoozeable(until, Date.now(), 0)) throw new Error('Pick a time that hasn’t gone yet.')
    await store.setSnoozed(chatIds, until, top)
    // Not waited for: a look already running that fails isn't this snooze failing.
    void snoozes.check().catch(() => {})
  },
  pin: (chatId) => store.setPinned(chatId, true),
  unpin: (chatId) => store.setPinned(chatId, false),
  orderPinned: (chatIds) => store.orderPinned(chatIds),
  tag: (chatIds, tag) => store.tagChats(chatIds, checkedTag(tag), true),
  untag: (chatIds, tag) => store.tagChats(chatIds, tag, false),
  renameTag: (from, to) => store.renameTag(from, checkedTag(to)),
  deleteTag: (tag) => store.deleteTag(tag),
  search: (query) => store.search(query),
  filter: async () => state.chatFilter(),
  setFilter: async (filter) => state.setChatFilter(readFilter(filter)),
  export: async (chatId, part) => {
    const { fileName, markdown } = await chatAsMarkdown(store, await providers.models(), chatId, readChatPart(part))
    const path = await chatWindow.saveDialog({
      defaultPath: join(app.getPath('downloads'), fileName),
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    })
    if (!path) return null
    await writeFile(path, markdown)
    return basename(path)
  },
  openInEditor: async (chatId, part) => {
    const { fileName, markdown } = await chatAsMarkdown(store, await providers.models(), chatId, readChatPart(part))
    // A fresh copy each time. Emptied first, so a renamed chat doesn't leave its old copy behind,
    // but not of a handoff another app may still be about to read.
    const dir = editorCopies(chatId)
    await mkdir(dir, { recursive: true })
    for (const name of await readdir(dir)) {
      if (name !== HANDOFF) await rm(join(dir, name), { recursive: true, force: true })
    }
    const path = join(dir, fileName)
    await writeFile(path, markdown)
    return openInEditor(path, settings.settings.editor)
  },
  exportMarkdownFiles: async (chatIds) => {
    const [folder] = await chatWindow.openDialog({
      properties: ['openDirectory', 'createDirectory'],
      buttonLabel: 'Export here',
      message: 'Choose a folder for the chats, one Markdown file each.',
    })
    if (!folder) return null
    const ids = Array.isArray(chatIds) ? chatIds.filter((id): id is string => typeof id === 'string') : []
    return { folder: basename(folder), written: await writeMarkdownFiles(store, await providers.models(), ids, folder) }
  },
  markdown: async (chatId, part) =>
    (await chatAsMarkdown(store, await providers.models(), chatId, readChatPart(part))).markdown,
  viewing: (chatId) => chats.setViewing(chatId),
  info: (chatId) => chats.info(chatId),
  countTokens: (chatId) => chats.countTokens(chatId),
})
