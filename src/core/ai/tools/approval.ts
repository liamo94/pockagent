import type { ToolAnswer } from '@shared/types'

/**
 * Asking you before a tool runs (9.1). Coding agents like Claude Code do the same: reading is
 * usually allowed, while running commands or editing files needs a yes. The agent loop stops at
 * the call and waits: the reply shows a card where the call is, and nothing runs until you answer.
 * See docs/concepts/tools.md.
 */
export interface ApprovalRequest {
  chatId: string
  toolCallId: string
  toolName: string
  input: unknown
  /**
   * The reply has read outside text since it began (a fetched page: 9.19), which could have told
   * the model to call this. It asks even if you allowed the tool.
   */
  afterOutside?: boolean
}

/** Your answer: run it, or don't, with why when you said. */
export type ApprovalAnswer = { allow: true } | { allow: false; reason?: string }

/**
 * Resolves to your answer. `waiting` is called when it really has to ask you, so the call can say
 * it's waiting; `again` when the tool was allowed but asks anyway, after outside text (9.19).
 * `signal` ends the wait, as no.
 */
export type Approver = (
  request: ApprovalRequest,
  signal: AbortSignal,
  waiting?: (again: boolean) => void,
) => Promise<ApprovalAnswer>

/** For tests, and anywhere nothing can ask you: tools that need approval are refused. */
export const refuseAll: Approver = async () => ({ allow: false })

/** What the model is told when you said no: a tool result, so it can try another way. */
export const deniedText = (reason?: string): string =>
  reason?.trim() ? `The user said no, and why: ${reason.trim()}` : 'The user said no.'

/**
 * The calls waiting for you, and the answers that settle them. A tool you allowed everywhere
 * (Settings → Tools) or in this chat (Allow in this chat) runs without asking, unless the reply has
 * read outside text since it began (9.19). Each wait ends when you answer, or when the reply is
 * stopped.
 */
export class Approvals {
  private waiting = new Map<string, { request: ApprovalRequest; settle: (answer: ApprovalAnswer) => void }>()

  constructor(
    private readonly deps: {
      /** Whether `toolName` runs without asking in `chatId`: allowed everywhere, or in that chat. */
      allowed: (chatId: string, toolName: string) => Promise<boolean> | boolean
      /** Allows `toolName` for the rest of `chatId` (Allow in this chat). */
      allowInChat: (chatId: string, toolName: string) => Promise<void> | void
      /** A call started waiting for you: tell you, if you aren't looking. */
      onWaiting?: (request: ApprovalRequest) => void
      /** It stopped waiting: answered, or the reply stopped. */
      onSettled?: (request: ApprovalRequest) => void
    },
  ) {}

  approve: Approver = async (request, signal, waiting) => {
    const allowed = await this.deps.allowed(request.chatId, request.toolName)
    if (allowed && !request.afterOutside) return { allow: true }
    if (signal.aborted) return { allow: false }
    return new Promise((resolve) => {
      const settle = (answer: ApprovalAnswer): void => {
        signal.removeEventListener('abort', stop)
        this.waiting.delete(request.toolCallId)
        this.deps.onSettled?.(request)
        resolve(answer)
      }
      const stop = (): void => settle({ allow: false })
      signal.addEventListener('abort', stop, { once: true })
      this.waiting.set(request.toolCallId, { request, settle })
      waiting?.(allowed)
      this.deps.onWaiting?.(request)
    })
  }

  /** Answers a waiting call. Resolves to false when it isn't waiting any more (answered, or stopped). */
  async answer(toolCallId: string, answer: ToolAnswer): Promise<boolean> {
    const found = this.waiting.get(toolCallId)
    if (!found) return false
    if ('deny' in answer) {
      found.settle({ allow: false, ...(answer.reason?.trim() && { reason: answer.reason.trim() }) })
      return true
    }
    if (answer.allow === 'chat') await this.deps.allowInChat(found.request.chatId, found.request.toolName)
    found.settle({ allow: true })
    return true
  }

  /** Whether any call in `chatId` is waiting for you. */
  waitingIn(chatId: string): boolean {
    return [...this.waiting.values()].some((w) => w.request.chatId === chatId)
  }
}
