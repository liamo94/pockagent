import { oneLine } from './format'
import { fuzzySort } from './fuzzy'
import type { PluginCommand, PluginInfo } from './plugins'
import type { SkillInfo } from './skills'
import type { HarnessCommand, SavedPrompt } from './types'

/**
 * The `/` menu in the composer: a few built-in commands, your saved prompts, plugins' and Claude
 * Code's commands, and skills at the bottom (9.8; `$` has a menu of its own). It opens while your
 * message is a `/` and one word, so a path or a URL later in a message never opens it.
 */

export type SlashBuiltinId = 'model' | 'shape' | 'new' | 'system' | 'mcp' | 'clear'

export const SLASH_BUILTINS: { id: SlashBuiltinId; title: string }[] = [
  { id: 'model', title: 'Choose model…' },
  { id: 'shape', title: 'Reply shape…' },
  { id: 'new', title: 'New chat' },
  { id: 'system', title: 'System prompt…' },
  { id: 'mcp', title: 'MCP servers…' },
  { id: 'clear', title: 'Clear the composer' },
]

export type SlashItem =
  | { kind: 'builtin'; id: SlashBuiltinId; name: string; title: string }
  | { kind: 'prompt'; prompt: SavedPrompt; name: string; title: string }
  /** Picking one writes `$name`, as the `$` menu does, so the model gets its instructions (9.8). */
  | { kind: 'skill'; skill: Pick<SkillInfo, 'id' | 'name' | 'description'>; name: string; title: string }
  /** A plugin's command (9.9): picking it waits for what you type after it. */
  | { kind: 'command'; command: SlashCommand; name: string; title: string }
  /** Claude Code's own command, in a chat it works in: it goes as you type it, and Claude Code runs it. */
  | { kind: 'harness'; command: HarnessCommand; name: string; title: string }

/** A plugin's command, with what you type after / for it and the plugin it's from. */
export interface SlashCommand extends PluginCommand {
  slash: string
  plugin: string
}

/**
 * The commands of the plugins that are on, each under its own name, or `plugin:name` when two
 * plugins have one of the same name (as Claude Code tells them apart).
 */
export function pluginCommands(plugins: Pick<PluginInfo, 'name' | 'commands' | 'enabled'>[]): SlashCommand[] {
  const all = plugins.filter((p) => p.enabled).flatMap((p) => p.commands.map((c) => ({ ...c, plugin: p.name })))
  const clash = (name: string): boolean => all.filter((c) => c.name === name).length > 1
  const named = all.map((c) => ({ ...c, slash: clash(c.name) ? `${c.plugin}:${c.name}` : c.name }))
  // One plugin both yours and Claude Code's still clashes: the first (yours) keeps the name.
  return named.filter((c, i) => named.findIndex((d) => d.slash === c.slash) === i)
}

/** What you've typed after the `/`, or null when the menu shouldn't show. */
export function slashQuery(text: string): string | null {
  const match = /^\/(\S*)$/.exec(text)
  return match ? match[1]! : null
}

/**
 * The menu for `query`, best match first: the built-ins, your prompts, the commands, then skills.
 * A skill goes above a command only when it matches better.
 */
export function slashItems(
  prompts: SavedPrompt[],
  query: string,
  skills: Pick<SkillInfo, 'id' | 'name' | 'description'>[] = [],
  commands: SlashCommand[] = [],
  harness: HarnessCommand[] = [],
): SlashItem[] {
  const items: SlashItem[] = [
    ...SLASH_BUILTINS.map((b) => ({ kind: 'builtin' as const, id: b.id, name: b.id, title: b.title })),
    ...prompts.map((prompt) => ({
      kind: 'prompt' as const,
      prompt,
      name: prompt.name,
      title: oneLine(prompt.text) || 'No text',
    })),
    ...commands.map((command) => ({
      kind: 'command' as const,
      command,
      name: command.slash,
      title: oneLine(command.description),
    })),
    // One of pockagent's own of the same name wins, as it's what / did before. Claude Code lists
    // its skills and plugins' commands too, which are here already as pockagent's.
    ...harness
      .filter(
        (command) =>
          !skills.some((skill) => skill.name === command.name) &&
          !commands.some((c) => c.slash === command.name || `${c.plugin}:${c.name}` === command.name),
      )
      .map((command) => ({
        kind: 'harness' as const,
        command,
        name: command.name,
        title: oneLine(command.description),
      })),
    ...skills.map((skill) => ({ kind: 'skill' as const, skill, name: skill.name, title: oneLine(skill.description) })),
  ]
  // Typed words can run together after a slash (`/codereview`), so match the name without spaces too.
  return fuzzySort(items, query, (item) => `${item.name} ${item.name.replace(/\s+/g, '')}`)
}
