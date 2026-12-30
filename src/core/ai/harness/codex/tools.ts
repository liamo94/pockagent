import { describeClaudeTool } from '../claude-code/tools'
import { OUR_SERVER } from '../work'

/**
 * Codex's own tools (9.13), as pockagent shows them: a command (`shell`), an edit (`apply_patch`,
 * with each file's diff), a web search, an MCP server's tool. Codex runs them; this says what each
 * is in a few words, and what it returned.
 */

export interface CodexCall {
  toolName: string
  input: Record<string, unknown>
  summary: string
  output?: string
  failed?: boolean
}

/** One file an edit changes, as Codex sends it. */
interface Change {
  path: string
  kind?: { type: string }
  diff?: string
}

/**
 * The command inside Codex's shell wrapper: it runs each as `/bin/zsh -lc "…"`, which says nothing
 * about what runs, and would make every command look like a call to zsh.
 */
export function unwrapCommand(command: string): string {
  const wrapped = /^(?:\/bin\/|\/usr\/bin\/)?(?:ba|z)?sh\s+-l?c\s+(["'])([\s\S]*)\1$/.exec(command.trim())
  if (!wrapped) return command
  return wrapped[1] === '"' ? wrapped[2]!.replace(/\\(["\\$`])/g, '$1') : wrapped[2]!
}

const shortPaths = (changes: Change[], folder: string): string =>
  changes.map((c) => describeClaudeTool('Read', { file_path: c.path }, folder).replace(/^Read /, '')).join(', ')

/** A Codex item as a call to show, or null for what isn't one (its messages, its plan). */
export function codexItemCall(item: { type: string; [field: string]: unknown }, folder: string): CodexCall | null {
  const status = item.status as string | undefined
  const failed = status === 'failed' || status === 'declined'
  switch (item.type) {
    case 'commandExecution': {
      const command = unwrapCommand(String(item.command ?? ''))
      const output = item.aggregatedOutput as string | null | undefined
      return {
        toolName: 'shell',
        input: { command },
        summary: describeClaudeTool('Bash', { command }, folder),
        ...(output != null && { output }),
        failed: failed || (typeof item.exitCode === 'number' && item.exitCode !== 0),
      }
    }
    case 'fileChange': {
      const changes = (item.changes as Change[] | undefined) ?? []
      return {
        toolName: 'apply_patch',
        input: { changes },
        summary: `Edit ${shortPaths(changes, folder) || 'files'}`,
        ...(status && status !== 'inProgress' && { output: failed ? `Not applied (${status}).` : 'Applied.' }),
        failed,
      }
    }
    case 'mcpToolCall': {
      const result = item.result as { content?: { type: string; text?: string }[] } | null | undefined
      const error = item.error as { message?: string } | null | undefined
      const text = result?.content?.map((c) => (c.type === 'text' ? c.text : `[${c.type}]`)).join('\n')
      const input = (item.arguments as Record<string, unknown>) ?? {}
      // Ours (15.12), through pockagent's own server, go by their own names, as Claude Code's do.
      if (item.server === OUR_SERVER) {
        const name = String(item.tool)
        return {
          toolName: name,
          input,
          summary: describeClaudeTool(name, input, folder),
          ...((text ?? error?.message) !== undefined && { output: text ?? error?.message }),
          failed: !!error || failed || !!(result as { isError?: boolean } | null)?.isError,
        }
      }
      return {
        toolName: `mcp__${String(item.server)}__${String(item.tool)}`,
        input,
        summary: `Use ${String(item.tool)} from ${String(item.server)}`,
        ...((text ?? error?.message) !== undefined && { output: text ?? error?.message }),
        failed: !!error || failed,
      }
    }
    case 'webSearch': {
      const query = String(item.query ?? '')
      return { toolName: 'web_search', input: { query }, summary: describeClaudeTool('WebSearch', { query }, folder) }
    }
    default:
      return null
  }
}
