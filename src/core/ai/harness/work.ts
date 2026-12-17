import { realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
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
  /**
   * Whether its edits in the folder ask first (Settings → Tools, Liam's list): `allow` lets them go,
   * `ask` asks. Left out, the harness's own setting decides: Claude Code's `defaultMode`.
   */
  edits?: 'ask' | 'allow'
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
  /**
   * The harness lets it go without asking: an edit in the folder, with edits allowed (`edits`, or
   * its own setting). It's said so its row and the tool log show who let it.
   */
  allowed?: 'edits'
}

/**
 * Folders an allowed edit still asks about: the harnesses' own settings (permissions, hooks, MCP
 * servers) and git's (hooks run commands), as editing them could let more run without asking.
 */
const GUARDED = ['.git', '.claude', '.codex', '.mcp.json']

/**
 * Whether `path` is a file in `folder` that an allowed edit may change without asking: inside it once
 * links are followed (so a link out of it doesn't count), and not in GUARDED.
 */
export function editableIn(folder: string, path: string): boolean {
  const inside = relative(realPath(folder), realPath(resolve(folder, path)))
  if (!inside || isAbsolute(inside)) return false
  const [first] = inside.split(sep)
  return first !== '..' && !GUARDED.includes(first!)
}

/** `path` with links followed, as far as it exists: a file not written yet takes its folder's. */
function realPath(path: string): string {
  const rest: string[] = []
  for (let dir = path; ; dir = dirname(dir)) {
    try {
      return join(realpathSync(dir), ...rest)
    } catch {
      if (dirname(dir) === dir) return path
      rest.unshift(basename(dir))
    }
  }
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

/**
 * A harness's plain chat with the web (12.22): its own web search, and Claude Code's page reading
 * (`WebFetch`), which asks you per site on pockagent's card as fetch_page does. Nothing else of
 * its own: plain chat still can't read files or run commands. Search is the provider's own tool,
 * so it shows as one, with Sources.
 */
export interface HarnessWeb {
  search: boolean
  /** Claude Code's WebFetch. */
  fetch: boolean
  approve: HarnessWork['approve']
}

/** A harness model that can search in plain chat: Claude Code's and Codex's. */
export interface SearchesWeb {
  withWeb(web: HarnessWeb): LanguageModelV4
}

export const searchesWeb = (model: LanguageModelV4): model is LanguageModelV4 & SearchesWeb =>
  typeof (model as Partial<SearchesWeb>).withWeb === 'function'

/**
 * Marks a harness's web search in its call's `HARNESS_METADATA` (12.22): the agent loop shows it
 * as the provider's searches are, a "Searched:" row and Sources, not as a tool it ran in a folder.
 */
export interface HarnessCallMetadata {
  summary?: string
  search?: true
}

/**
 * The pages a search found, from Claude Code's WebSearch result: "Links: [{"title":…,"url":…}]".
 * Falls back to any links in it.
 */
export function searchLinks(result: string): { url: string; title?: string }[] {
  const listed = /Links:\s*(\[[\s\S]*?\])\s*(?:\n|$)/.exec(result)?.[1]
  if (listed) {
    try {
      const links = JSON.parse(listed) as { url?: unknown; title?: unknown }[]
      return links.flatMap((link) =>
        typeof link.url === 'string'
          ? [{ url: link.url, ...(typeof link.title === 'string' && link.title && { title: link.title }) }]
          : [],
      )
    } catch {
      // Not the list it usually is: any links will do.
    }
  }
  return [...new Set(result.match(/https?:\/\/[^\s"'<>)\]]+/g) ?? [])].map((url) => ({ url }))
}
