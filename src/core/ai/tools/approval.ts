/**
 * Asking you before a tool runs. Coding agents like Claude Code do the same: reading is usually
 * allowed, while running commands or editing files needs a yes. See docs/concepts/tools.md.
 */
export interface ApprovalRequest {
  chatId: string
  toolCallId: string
  toolName: string
  input: unknown
}

/** Resolves to true to run the tool, false to refuse it. */
export type Approver = (request: ApprovalRequest) => Promise<boolean>

/** Until the popup can ask you (ROADMAP.md, Phase 3), tools that need approval are refused. */
export const refuseAll: Approver = async () => false
