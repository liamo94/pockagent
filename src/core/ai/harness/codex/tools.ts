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
 * about what runs, and would make every command look like a call to zsh. Codex quotes the command
 * as one shell word, and one with both kinds of quote comes in pieces, each quoted its own way:
 * `'… Bearer '\"'$(cat …)'` (15.12 review), so it's read as the shell would.
 */
export function unwrapCommand(command: string): string {
  const wrapped = /^(?:\/bin\/|\/usr\/bin\/)?(?:ba|z)?sh\s+-l?c\s+([\s\S]+)$/.exec(command.trim())
  return (wrapped && shellWord(wrapped[1]!)) ?? command
}

/** One shell word, unquoted, or null when it isn't exactly one (a space outside quotes, say). */
function shellWord(text: string): string | null {
  let word = ''
  let i = 0
  while (i < text.length) {
    const c = text[i]!
    if (c === "'") {
      const end = text.indexOf("'", i + 1)
      if (end < 0) return null
      word += text.slice(i + 1, end)
      i = end + 1
    } else if (c === '"') {
      // Inside double quotes a backslash escapes only these; before anything else it stays.
      i++
      while (i < text.length && text[i] !== '"') {
        if (text[i] === '\\' && i + 1 < text.length && '"\\$`\n'.includes(text[i + 1]!)) i++
        word += text[i++]
      }
      if (i >= text.length) return null
      i++
    } else if (c === '\\') {
      if (i + 1 >= text.length) return null
      word += text[i + 1]
      i += 2
    } else if (/\s/.test(c)) {
      return null
    } else {
      word += c
      i++
    }
  }
  return word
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
