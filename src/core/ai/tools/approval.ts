import { isQuestionTool } from '@shared/questions'
import { REQUEST_SECRET_TOOL } from '@shared/secret-request'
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
  /** What allowing it in the chat covers, when not the whole tool: fetch's site (Tool.scope, 9.4). */
  scope?: string
  /** It asks whatever you allowed: a command that reads a secret you gave (request_secret). */
  always?: boolean
}

/**
 * Calls only you can answer, so no allowance covers them: a harness's questions, its plan
 * (ExitPlanMode) and a request for a secret. A chat that allowed one before they had cards of their
 * own would otherwise send the question back unanswered, or go ahead with a plan nobody read.
 */
export const alwaysAsks = (toolName: string): boolean =>
  isQuestionTool(toolName) || toolName === 'ExitPlanMode' || toolName === REQUEST_SECRET_TOOL

/** What a chat keeps for an allowed tool: its name, or its name and scope ("fetch_page:example.com"). */
export const allowanceOf = (toolName: string, scope?: string): string => (scope ? `${toolName}:${scope}` : toolName)

/**
 * Your answer: run it, or don't, with why when you said. A yes says who gave it (9.3): you on its
 * card, or the chat's or Settings' allowance.
 */
export type ApprovalAnswer =
  | { allow: true; by: 'asked' | 'chat' | 'everywhere'; answers?: Record<string, string[]> }
  | { allow: false; reason?: string }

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
  /** By chat and call: a local model's server can number its calls the same in every chat ("call_0"). */
  private waiting = new Map<string, { request: ApprovalRequest; settle: (answer: ApprovalAnswer) => void }>()

  constructor(
    private readonly deps: {
      /**
       * Whether `toolName` runs without asking in `chatId`: allowed everywhere, or in that chat, all
       * of it or for `scope` (fetch's site).
       */
      allowed: (
        chatId: string,
        toolName: string,
        scope?: string,
      ) => Promise<'chat' | 'everywhere' | false> | 'chat' | 'everywhere' | false
      /** Allows `toolName` (for `scope`, when it has one) for the rest of `chatId` (Allow in this chat). */
      allowInChat: (chatId: string, toolName: string, scope?: string) => Promise<void> | void
      /** A call started waiting for you: tell you, if you aren't looking. */
      onWaiting?: (request: ApprovalRequest) => void
      /** It stopped waiting: answered, or the reply stopped. */
      onSettled?: (request: ApprovalRequest) => void
    },
  ) {}

  approve: Approver = async (request, signal, waiting) => {
    const allowed =
      !request.always &&
      !alwaysAsks(request.toolName) &&
      (await this.deps.allowed(request.chatId, request.toolName, request.scope))
    if (allowed && !request.afterOutside) return { allow: true, by: allowed }
    if (signal.aborted) return { allow: false }
    return new Promise((resolve) => {
      const settle = (answer: ApprovalAnswer): void => {
        signal.removeEventListener('abort', stop)
        this.waiting.delete(keyOf(request.chatId, request.toolCallId))
        this.deps.onSettled?.(request)
        resolve(answer)
      }
      const stop = (): void => settle({ allow: false })
      signal.addEventListener('abort', stop, { once: true })
      this.waiting.set(keyOf(request.chatId, request.toolCallId), { request, settle })
      waiting?.(!!allowed)
      this.deps.onWaiting?.(request)
    })
  }

  /** Answers a waiting call. Resolves to false when it isn't waiting any more (answered, or stopped). */
  async answer(chatId: string, toolCallId: string, answer: ToolAnswer): Promise<boolean> {
    const found = this.waiting.get(keyOf(chatId, toolCallId))
    if (!found) return false
    if ('deny' in answer) {
      found.settle({ allow: false, ...(answer.reason?.trim() && { reason: answer.reason.trim() }) })
      return true
    }
    // A question (a harness's AskUserQuestion): what you picked goes with the yes.
    if ('answers' in answer) {
      found.settle({ allow: true, by: 'asked', answers: answer.answers })
      return true
    }
    if (answer.allow === 'chat' && !alwaysAsks(found.request.toolName) && !found.request.always) {
      const { chatId, toolName, scope } = found.request
      await this.deps.allowInChat(chatId, toolName, scope)
      // Cards the new allowance covers, waiting beside this one (hand_off's workers run at once),
      // go ahead too: had the chat allowed it first, they would never have asked.
      for (const other of [...this.waiting.values()]) {
        const r = other.request
        const covered = r.chatId === chatId && r.toolName === toolName && r.scope === scope
        if (other !== found && covered && !r.afterOutside && !r.always) other.settle({ allow: true, by: 'chat' })
      }
    }
    found.settle({ allow: true, by: 'asked' })
    return true
  }

  /** Whether any call in `chatId` is waiting for you. */
  waitingIn(chatId: string): boolean {
    return [...this.waiting.values()].some((w) => w.request.chatId === chatId)
  }
}

const keyOf = (chatId: string, toolCallId: string): string => `${chatId}\n${toolCallId}`
