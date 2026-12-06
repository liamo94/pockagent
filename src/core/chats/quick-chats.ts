import { sameModel } from '@shared/model-ref'
import type { SelectionChoice } from '@shared/selection-actions'
import type { AppEvent, AttachmentInput, NewChat } from '@shared/types'
import type { ProviderRegistry } from '../ai/models/registry'
import { selectionInstruction, selectionMessage } from '../ai/prompts/selection'
import type { SettingsStore } from '../settings/settings-store'
import type { ChatStore } from '../storage/chat-store'
import { promptFiles } from '../storage/prompt-files'
import type { ChatService } from './chat-service'

interface Deps {
  store: ChatStore
  chats: Pick<ChatService, 'send'>
  providers: Pick<ProviderRegistry, 'models' | 'defaultModel'>
  settings: SettingsStore
  emit: (event: AppEvent) => void
}

/**
 * The chats the compact answer view starts from outside the window: a quick answer (⌃⌥Q), and
 * acting on selected text (⌃⌥A). Each is an ordinary new chat, so it's in your history and opens
 * in full. Both resolve to the chat once its reply has started.
 */
export class QuickChats {
  constructor(private deps: Deps) {}

  /** Asks `question` in a new chat, and asks the model to keep the reply short. */
  async ask(question: string, start: NewChat): Promise<string> {
    const chatId = await this.create(start)
    await this.deps.chats.send(chatId, question.trim(), [], { quick: true })
    return chatId
  }

  /**
   * Sends the selection to a new chat with what you picked to do with it, as one message
   * (prompts/selection.ts). A saved prompt brings its own text, model, system prompt and files.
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
    const systemPrompt = prompt.systemPrompt ?? start.systemPrompt
    const files = await promptFiles(this.deps.store, prompt)
    return this.send({ model, systemPrompt }, selectionMessage(prompt.text, text), files)
  }

  private async send(start: NewChat, text: string, files: AttachmentInput[]): Promise<string> {
    const chatId = await this.create(start)
    await this.deps.chats.send(chatId, text, files)
    return chatId
  }

  private async create({ model, systemPrompt }: NewChat): Promise<string> {
    const chosen = model ?? (await this.deps.providers.defaultModel())
    if (!chosen) throw new Error('Add an API key or connect Claude Code first.')
    return (await this.deps.store.createChat(chosen, systemPrompt)).id
  }
}
