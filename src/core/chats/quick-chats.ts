import { randomUUID } from 'node:crypto'
import { providerKind } from '@shared/accounts'
import { sameModel } from '@shared/model-ref'
import { fillPlaceholders, placeholdersIn } from '@shared/placeholders'
import { dueText } from '@shared/schedule'
import { describeSecrets, findSecrets, maskSecrets, Masks } from '@shared/secrets'
import { pastLimitMessage } from '@shared/spending'
import type { SelectionChoice } from '@shared/selection-actions'
import { replyFormat } from '@shared/structured'
import { findPersona, personaSettings } from '@shared/personas'
import type {
  AppEvent,
  AttachmentInput,
  ChatWorktree,
  WorktreeAsk,
  ModelRef,
  NewChat,
  Persona,
  ReplyFormat,
  SavedPrompt,
} from '@shared/types'
import type { ProviderRegistry } from '../ai/models/registry'
import { savedPromptMessage, selectionInstruction, selectionMessage } from '../ai/prompts/selection'
import type { SpendingGate } from '../ai/spending-limit'
import { log } from '../problems/log'
import type { SettingsStore } from '../settings/settings-store'
import type { ChatStore } from '../storage/chat-store'
import { promptFiles } from '../storage/prompt-files'
import type { Worktrees } from '../folders/worktrees'
import type { ChatService } from './chat-service'

interface Deps {
  store: ChatStore
  chats: Pick<ChatService, 'send'>
  providers: Pick<ProviderRegistry, 'models' | 'defaultModel'>
  settings: SettingsStore
  emit: (event: AppEvent) => void
  /** The clipboard's text for `{{clipboard}}`, or null when a password manager marked it private. */
  clipboardText: () => Promise<string | null>
  /** Today for `{{date}}` (`today` in shared/placeholders.ts). */
  date: () => string
  /** Reads a saved prompt's documents: DocumentReader in the app. */
  readDocument?: Parameters<typeof promptFiles>[2]
  /**
   * Your spending limits (14.4): past one, no new chat is made for a model that charges, so a
   * scheduled prompt or a task the model starts leaves no empty chat behind.
   */
  spending?: Pick<SpendingGate, 'stops'>
  /** Copies a chat's worktree, or its folder, for a task started from it (start_chat). */
  worktrees?: Pick<Worktrees, 'fork' | 'forkFolder' | 'remove'>
  /**
   * A worktree on a branch or pull request for a task that's to start there (start_chat's `branch`
   * or `pr`, 15.11): chat-switch.ts `startOn`. Rejects, saying why, when it isn't there.
   */
  worktreeOn?: (chatId: string, folder: string, ask: WorktreeAsk) => Promise<ChatWorktree>
  /**
   * The skills a saved prompt's own text names as `$name` (shared/skill-mentions.ts), as
   * attachments: run from the composer they're picked there, and these runs don't go through it.
   */
  namedSkills?: (text: string) => AttachmentInput[]
}

/**
 * The chats the compact answer view starts from outside the window: a quick answer (⌃⌥Q, or ⌃⌥S
 * with a screenshot), and acting on selected text (⌃⌥A); and background tasks (9.14), started from
 * anywhere. Each is an ordinary new chat, so it's in your history and opens in full. Both resolve to the chat once its reply has started.
 */
export class QuickChats {
  constructor(private deps: Deps) {}

  /**
   * Asks `question` in a new chat, and asks the model to keep the reply short. `files`: what it's
   * about, like ⌃⌥S's screenshot.
   */
  async ask(question: string, start: NewChat, files: AttachmentInput[] = []): Promise<string> {
    const chatId = await this.create(start)
    await this.deps.chats.send(chatId, question.trim(), files, { quick: true })
    return chatId
  }

  /**
   * Asks a follow-up in a quick answer's chat (12.31), short as the first, on `model` when you
   * picked another for it: the chat keeps that model from then on, as a chat's model menu does.
   */
  async followUp(chatId: string, question: string, model?: ModelRef): Promise<void> {
    if (!question.trim()) throw new Error('Type a follow-up first.')
    const chat = await this.deps.store.getChat(chatId)
    if (!chat) throw new Error('That chat no longer exists.')
    if (model && !sameModel(chat.model, model)) await this.deps.store.updateChat(chatId, { model })
    await this.deps.chats.send(chatId, question.trim(), [], { quick: true })
  }

  /**
   * Sends the selection to a new chat with what you picked to do with it, as one message
   * (prompts/selection.ts). A saved prompt brings its own text, model, system prompt and files,
   * and its placeholders are filled in.
   */
  async act(text: string, choice: SelectionChoice, start: NewChat): Promise<string> {
    if (choice.kind === 'action') {
      const instruction = selectionInstruction(choice.action, this.deps.settings.settings.translateTo)
      return this.send(start, selectionMessage(instruction, text), [])
    }
    const prompt = await this.deps.store.getPrompt(choice.promptId)
    if (!prompt) throw new Error('That saved prompt no longer exists.')
    let model = start.model
    if (prompt.model) {
      if ((await this.deps.providers.models()).some((m) => sameModel(m, prompt.model))) model = prompt.model
      else {
        const message = `${prompt.model.modelId} isn’t available, so the chat keeps its model.`
        this.deps.emit({ type: 'toast', kind: 'info', message })
      }
    }
    // The prompt's own system prompt replaces the persona's, so the chat isn't that persona's.
    const own = prompt.systemPrompt !== null
    const systemPrompt = own ? prompt.systemPrompt : start.systemPrompt
    const files = await this.promptFiles(prompt)
    const clipboard = await this.placeholderClipboard(prompt.text)
    const message = savedPromptMessage(prompt.text, text, { clipboard, date: this.deps.date() })
    const chat = { ...start, model, systemPrompt, personaId: own ? null : start.personaId }
    return this.send(chat, message, files, replyFormat(prompt))
  }

  /**
   * A saved prompt's files, then the skills its own text names (`$review`): not ones the clipboard
   * or your words bring, which stay text, as pasting them does.
   */
  private async promptFiles(prompt: SavedPrompt): Promise<AttachmentInput[]> {
    const files = await promptFiles(this.deps.store, prompt, this.deps.readDocument)
    return [...files, ...(this.deps.namedSkills?.(prompt.text) ?? [])]
  }

  /**
   * What `{{clipboard}}` becomes: read only for a prompt that has it, and never a password. A
   * secret in it is masked (7.16), since no composer shows it here to stop on, and a toast says so.
   * With Check for secrets off, it goes as it is.
   */
  private async placeholderClipboard(prompt: string): Promise<string> {
    if (!placeholdersIn(prompt).has('clipboard')) return ''
    const text = await this.deps.clipboardText()
    if (text === null) {
      const message = 'Your clipboard holds a password, so {{clipboard}} was left empty.'
      this.deps.emit({ type: 'toast', kind: 'info', message })
      return ''
    }
    const secrets = this.deps.settings.settings.checkSecrets ? findSecrets(text) : []
    if (secrets.length === 0) return text
    const message = `Masked ${describeSecrets([{ where: 'the clipboard', secrets }])}.`
    this.deps.emit({ type: 'toast', kind: 'info', message })
    return maskSecrets(text, secrets, new Masks())
  }

  private async send(
    start: NewChat,
    text: string,
    files: AttachmentInput[],
    format: ReplyFormat | null = null,
  ): Promise<string> {
    const chatId = await this.create(start)
    await this.deps.chats.send(chatId, text, files, { format })
    return chatId
  }

  /**
   * A background task (9.14): `text` in a new chat that runs without opening, with more steps
   * before it asks to go on, and pings you when it's done. `start` can carry a folder and the Web
   * toggle, from the chat you started it in, and `format`, the reply shape the composer had picked.
   */
  async task(
    text: string,
    start: NewChat,
    files: AttachmentInput[] = [],
    format: ReplyFormat | null = null,
  ): Promise<string> {
    if (!text.trim() && files.length === 0) throw new Error('Say what it should do.')
    const chatId = await this.create(start, { task: true })
    await this.deps.chats.send(chatId, text.trim(), files, { format })
    return chatId
  }

  /**
   * A saved prompt's scheduled run (9.15), due at `due`: a background task (9.14) in a new chat,
   * with the prompt's text (placeholders filled in), model, instructions, files and reply shape,
   * named after the prompt and when it was due, so a late one says so. Resolves to the chat.
   */
  async scheduled(prompt: SavedPrompt, due: Date): Promise<string> {
    let model = prompt.model
    if (model && !(await this.deps.providers.models()).some((m) => sameModel(m, model))) model = null
    const chatId = await this.create({ model, systemPrompt: prompt.systemPrompt }, { task: true })
    await this.deps.store.updateChat(chatId, { title: `${prompt.name} · ${dueText(due)}`, titleSource: 'user' })
    const files = await this.promptFiles(prompt)
    const clipboard = await this.placeholderClipboard(prompt.text)
    const message = fillPlaceholders(prompt.text, { clipboard, date: this.deps.date(), selection: '' }).text.trim()
    await this.deps.chats.send(chatId, message || prompt.name, files, { format: replyFormat(prompt) })
    return chatId
  }

  /**
   * A new chat for the command-line tool (10.8), with `model` or the default model, and Settings'
   * persona for new chats: an ordinary chat, in your history, that you send to yourself. Or a
   * temporary one (`--temporary`), never saved; one linked to `folder` (`--here`); one with a saved
   * prompt's own `systemPrompt`, which replaces the persona's as running it in the window does.
   */
  async forCommandLine(
    {
      model,
      temporary = false,
      folder = null,
      systemPrompt,
    }: { model: ModelRef | null; temporary?: boolean; folder?: string | null; systemPrompt?: string | null },
    personas: Persona[],
  ): Promise<string> {
    const persona = findPersona(personas, this.deps.settings.settings.newChatPersona)
    // A persona's model that isn't connected is left out, as when you pick it.
    const from = persona ? personaSettings(persona, await this.deps.providers.models()).settings : {}
    const own = systemPrompt !== undefined && systemPrompt !== null
    return this.create(
      {
        model: model ?? from.model ?? null,
        systemPrompt: own ? systemPrompt : (from.systemPrompt ?? null),
        reasoning: from.reasoning ?? null,
        personaId: own ? null : (from.personaId ?? null),
      },
      { temporary, folder },
    )
  }

  /**
   * A saved prompt run from the command line (`--prompt`): its text with the placeholders filled,
   * your words in it as ⌃⌥A's selection would be, its files and its reply shape. The model it
   * names, when connected, goes to a new chat (forCommandLine), as do its instructions.
   */
  async commandLinePrompt(
    prompt: SavedPrompt,
    words: string,
  ): Promise<{ message: string; files: AttachmentInput[]; format: ReplyFormat | null; model: ModelRef | null }> {
    const files = await this.promptFiles(prompt)
    const clipboard = await this.placeholderClipboard(prompt.text)
    const values = { clipboard, date: this.deps.date() }
    const message = words.trim()
      ? savedPromptMessage(prompt.text, words.trim(), values)
      : fillPlaceholders(prompt.text, values).text.trim()
    const connected = prompt.model && (await this.deps.providers.models()).some((m) => sameModel(m, prompt.model))
    return {
      message: message || prompt.name,
      files,
      format: replyFormat(prompt),
      model: connected ? prompt.model : null,
    }
  }

  private async create(
    {
      model,
      systemPrompt,
      reasoning,
      personaId,
      folder,
      webSearch,
      worksInFolder,
      harnessMode,
      tools,
      mcpOff,
      worktreeFrom,
      worktreeOn,
      startedFrom,
    }: NewChat,
    extra: { task?: boolean; temporary?: boolean; folder?: string | null } = {},
  ): Promise<string> {
    const chosen = model ?? (await this.deps.providers.defaultModel())
    if (!chosen) throw new Error('Add an API key or connect Claude Code first.')
    const past = await this.deps.spending?.stops(chosen.providerId)
    if (past) {
      log.info(`A new chat on ${providerKind(chosen.providerId)} didn’t start: past a spending limit`)
      throw new Error(pastLimitMessage(past))
    }
    const level = reasoning ?? this.deps.settings.settings.newChatThinking
    const settings = {
      systemPrompt,
      reasoning: level,
      personaId,
      ...(extra.temporary && { temporary: true }),
      ...(extra.folder && { folder: extra.folder }),
      ...(extra.task && {
        task: true,
        folder: folder ?? null,
        webSearch: webSearch ?? null,
        worksInFolder,
        harnessMode: harnessMode ?? null,
        // A chat the model started keeps the tools and servers turned off in the one it came from.
        ...(tools && { tools }),
        ...(mcpOff && { mcpOff }),
        ...(startedFrom && { startedFrom }),
      }),
    }
    if (!(extra.task && (worktreeFrom || worktreeOn))) return (await this.deps.store.createChat(chosen, settings)).id
    // Its worktree first, named for the chat it's for: one that can't be made leaves no chat behind.
    const id = randomUUID()
    const worktree = worktreeOn
      ? await this.worktreeOn(id, worktreeOn, folder ?? null)
      : await this.copyWorktree(id, worktreeFrom!, folder ?? null)
    try {
      // Made with its worktree, so there's never a chat (or one in Recently deleted) without it.
      await this.deps.store.createChat(chosen, { ...settings, id, worktree })
      return id
    } catch (error) {
      // A branch that was there before stays.
      if (worktree !== 'new') await this.deps.worktrees?.remove(worktree, true, !worktree.borrowed).catch(() => {})
      throw error
    }
  }

  /** A task's worktree on a branch or pull request (15.11): failing, it says which and why. */
  private async worktreeOn(chatId: string, ask: WorktreeAsk, folder: string | null): Promise<ChatWorktree> {
    const which = 'pr' in ask ? `#${ask.pr}` : ask.branch
    try {
      if (!this.deps.worktreeOn) throw new Error('Worktrees can’t be made here.')
      if (!folder) throw new Error('It has no folder.')
      return await this.deps.worktreeOn(chatId, folder, ask)
    } catch (error) {
      const said = error instanceof Error ? error.message.replace(/\.?$/, '.') : ''
      throw new Error(`Couldn’t start the new chat on ${which}. ${said}`.trim(), { cause: error })
    }
  }

  /**
   * A task's copy of the worktree of the chat it came from, or of the folder that chat works in.
   * One that can't be copied fails the task, saying why: working in the folder instead would share
   * its files with the chat it came from.
   */
  private async copyWorktree(
    chatId: string,
    from: NonNullable<NewChat['worktreeFrom']>,
    folder: string | null,
  ): Promise<ChatWorktree | 'new'> {
    try {
      if (from === 'new') return 'new'
      const worktrees = this.deps.worktrees
      if (!worktrees) throw new Error('Worktrees can’t be copied here.')
      if (from !== 'folder') return await worktrees.fork(from, chatId)
      if (!folder) throw new Error('It has no folder.')
      return await worktrees.forkFolder(folder, chatId)
    } catch (error) {
      const said = error instanceof Error ? error.message.replace(/\.?$/, '.') : ''
      throw new Error(`Couldn’t copy this chat’s files for the new chat. ${said}`.trim(), { cause: error })
    }
  }
}
