import type { LanguageModelV4 } from '@ai-sdk/provider'

/**
 * A harness at work (9.12): Claude Code with its own tools on, in the chat's folder. The harness
 * runs its agent loop itself, reading files, editing them and running commands, and pockagent
 * shows each step and asks you before the ones that change something. Its tool calls reach the
 * agent loop as calls the provider ran (`providerExecuted`), marked `dynamic` since no tool of ours
 * stands behind them. See docs/concepts/harnesses.md.
 */
export interface HarnessWork {
  /** The folder it works in: the chat's linked folder. */
  folder: string
  /** Its session to carry on (it remembers what it read and ran), or null to start one. */
  sessionId: string | null
  /** The session it ran in, once it says, to carry on next time. */
  onSession(sessionId: string): void
  /**
   * A tool call that needs your yes (an edit, a command, a page): asks you on its card in the reply.
   * `signal` ends the wait, as no.
   */
  approve(call: HarnessCall, signal: AbortSignal): Promise<{ allow: true } | { allow: false; reason?: string }>
  /** MCP servers to give it, in Claude Code's own config format, by name (9.24's folder consent). */
  mcpServers?: Record<string, unknown>
  /**
   * Just before its edit tools change a file (9.16): outside git, pockagent keeps a copy first, so
   * Undo doesn't rely on the harness.
   */
  beforeEdit?(path: string): Promise<void>
  /** Said before your message, carrying on its session: that you undid some of its changes (9.16). */
  note?: string
  /**
   * What its session had cost at API prices before this run. Claude Code reports a resumed
   * session's running total, so this run's share is the total less this.
   */
  spentBefore?: number
  /** The session's running total once this run ends, to subtract next time. */
  onSpent?(total: number): void
}

/** One of the harness's tool calls, as it asks to run it. */
export interface HarnessCall {
  toolCallId: string
  toolName: string
  input: Record<string, unknown>
  /** What it does in a few words, when the harness knows best ("Run `pnpm test`"). */
  summary?: string
  /** What "Allow in this chat" covers, when not the whole tool: a command by its program. */
  scope?: string
}

/**
 * The provider metadata key a harness's tool call carries: what it does in a few words, for its
 * row in the reply ("Edit src/app.ts").
 */
export const HARNESS_METADATA = 'harness'

/** A model that can work in a folder with its own tools: Claude Code's. */
export interface WorksInFolder {
  withWork(work: HarnessWork): LanguageModelV4
}

export const worksInFolder = (model: LanguageModelV4): model is LanguageModelV4 & WorksInFolder =>
  typeof (model as Partial<WorksInFolder>).withWork === 'function'
