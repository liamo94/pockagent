/**
 * Plugins (9.9): a folder in Claude Code's plugin format that bundles commands, skills and MCP
 * servers (and agents, hooks and language servers, which are Claude Code's and pockagent doesn't
 * use). pockagent takes the parts it has: commands join the / menu, skills join skills (9.8), and
 * MCP servers join MCP (9.6). See docs/concepts/skills.md and docs/concepts/mcp.md.
 */

/** Where a plugin comes from: added in pockagent (a folder, or cloned with git), or Claude Code's. */
export type PluginSource = 'pockagent' | 'claude-code'

/** A plugin's command: a prompt with a name, as `commands/<name>.md` has it. */
export interface PluginCommand {
  name: string
  description: string
  /** What to type after it, as the command says (`argument-hint`): "[file] [focus]". */
  argumentHint?: string
  /** The prompt, with `$ARGUMENTS` (and `$1`, `$2`…) where what you type after it goes. */
  body: string
}

export interface PluginInfo {
  /** `pockagent:review-tools` or `claude-code:swift-lsp@claude-plugins-official`. */
  id: string
  name: string
  version: string | null
  description: string
  source: PluginSource
  dir: string
  /** The git address it was cloned from, for Update. */
  git?: string
  commands: PluginCommand[]
  skills: string[]
  /** Its MCP servers, by name, with what each runs (or, on the web, its address). */
  mcpServers: { name: string; runs: string; web?: true }[]
  /** Parts it has that pockagent doesn't use: "agents", "hooks", "language servers"… */
  unused: string[]
  /** Off in Settings, or (Claude Code's) not enabled in Claude Code. */
  enabled: boolean
}

/** A command file: front matter (`description`, `argument-hint`) and the prompt after. */
export function parseCommandFile(name: string, text: string): PluginCommand {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text.replace(/^\uFEFF/, ''))
  const fields: Record<string, string> = {}
  for (const line of (match?.[1] ?? '').split(/\r?\n/)) {
    const field = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line)
    if (field) fields[field[1]!] = field[2]!.trim().replace(/^(["'])(.*)\1$/, '$2')
  }
  const body = (match ? match[2]! : text).trim()
  return {
    name,
    description:
      fields.description ||
      body
        .split('\n')
        .find((l) => l.trim())
        ?.replace(/^#+\s*/, '') ||
      name,
    ...(fields['argument-hint'] && { argumentHint: fields['argument-hint'] }),
    body,
  }
}

/** Whether a command takes something typed after it. */
export const takesArguments = (command: PluginCommand): boolean =>
  !!command.argumentHint || /\$(ARGUMENTS|\d)/.test(command.body)

/**
 * The command's prompt with what you typed after it: all of it for `$ARGUMENTS`, the words one by
 * one for `$1`, `$2`…, as Claude Code fills them in. Typed text with nowhere to go is added after.
 */
export function fillCommand(command: PluginCommand, typed: string): string {
  const args = typed.trim()
  const words = args ? args.split(/\s+/) : []
  if (!takesArguments(command)) return args ? `${command.body}\n\n${args}` : command.body
  return command.body.replace(/\$ARGUMENTS/g, args).replace(/\$(\d)/g, (_, n: string) => words[Number(n) - 1] ?? '')
}

/** `/name rest`: a typed command and what follows it, or null. */
export function typedCommand(text: string): { name: string; rest: string } | null {
  const match = /^\/([\w:.-]+)(?:\s+([\s\S]*))?$/.exec(text.trim())
  return match ? { name: match[1]!, rest: match[2] ?? '' } : null
}
