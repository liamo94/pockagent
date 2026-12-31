import { commandApplies, commandLabel, findCommand, type CommandContext, type CommandId } from './commands'
import { oneLine } from './format'
import { fuzzySort } from './fuzzy'
import type { PluginCommand, PluginInfo } from './plugins'
import type { SkillInfo } from './skills'
import type { HarnessCommand, SavedPrompt } from './types'

/**
 * The `/` menu in the composer: pockagent's own commands, your saved prompts, plugins' and Claude
 * Code's commands, and skills at the bottom (9.8; `$` has a menu of its own). It opens while your
 * message is a `/` and one word, so a path or a URL later in a message never opens it.
 */

export type SlashGroup = 'chat' | 'model' | 'project' | 'app'

/** The menu's headings for pockagent's own, in its order. */
export const SLASH_GROUPS: Record<SlashGroup, string> = { chat: 'Chat', model: 'Model', project: 'Project', app: 'App' }

/**
 * One of pockagent's own / commands: the commands people type in Claude Code and Codex, each
 * running the ⌘K command of its name where there is one, so the two can't drift apart.
 */
export interface SlashBuiltin {
  name: string
  group: SlashGroup
  /**
   * The ⌘K command it runs, whose `when` says whether the menu lists it and whose `why` says why
   * not; for /bookmark, whichever of two fits the chat. None for one that only opens Settings.
   */
  command?: CommandId | ((ctx: CommandContext) => CommandId)
  /** What the menu says, where the command's own name doesn't say it (or there's no command). */
  title?: string
  /**
   * What it takes after it: `<title>` it needs, so picking it writes `/rename ` and waits; `[name]`
   * it may have, so picking it runs it there and then. Typed with nothing after it, either runs
   * its ⌘K command, which asks.
   */
  hint?: string
  /** Other words that find it: Claude Code's and Codex's names for it. */
  aliases?: readonly string[]
  /** Why it can't run now, or null when it can: for one with no ⌘K command to say. */
  why?: (ctx: CommandContext) => string | null
}

/** Why a review command can't run: one is about a project's code. */
function reviewWhy(ctx: CommandContext): string | null {
  if (ctx.view !== 'chat') return 'there’s no chat'
  return ctx.folder ? null : 'the chat isn’t in a project'
}

export const SLASH_BUILTINS: readonly SlashBuiltin[] = [
  { name: 'new', group: 'chat', command: 'new-chat', hint: '[message]' },
  { name: 'compact', group: 'chat', command: 'compact-chat', hint: '[what to keep]' },
  // Asked on the side, even mid-reply, and answered above the composer: nothing goes in the chat.
  {
    name: 'btw',
    group: 'chat',
    title: 'Ask on the side',
    hint: '<question>',
    aliases: ['aside', 'side question'],
    why: (ctx) =>
      ctx.view !== 'chat' || !ctx.chat || ctx.messages.length === 0 ? 'there’s no chat to ask about' : null,
  },
  // Starts over in a new chat, as in Claude Code and Codex. Clear the composer is in ⌘K.
  { name: 'clear', group: 'chat', command: 'start-over', aliases: ['reset'] },
  { name: 'fork', group: 'chat', command: 'fork-chat', aliases: ['branch'] },
  { name: 'handoff', group: 'chat', command: 'move-to-new-chat' },
  { name: 'rename', group: 'chat', command: 'rename-chat', hint: '<title>' },
  { name: 'tag', group: 'chat', command: 'tag-chat', hint: '<tag>' },
  { name: 'done', group: 'chat', command: 'archive-chat', aliases: ['archive'] },
  {
    name: 'bookmark',
    group: 'chat',
    command: (ctx) => (ctx.chat && ctx.chat.pinned !== null ? 'remove-chat-bookmark' : 'bookmark-chat'),
  },
  { name: 'remember', group: 'chat', command: 'remember', hint: '<fact>' },
  { name: 'copy', group: 'chat', command: 'copy-last-reply' },
  { name: 'export', group: 'chat', command: 'export-chat' },
  { name: 'retry', group: 'chat', command: 'regenerate-reply', hint: '[model]', aliases: ['regenerate', 'rerun'] },
  { name: 'stop', group: 'chat', command: 'stop-reply', aliases: ['cancel'] },
  { name: 'resume', group: 'chat', command: 'open-chat', hint: '[chat]' },
  { name: 'temporary', group: 'chat', command: 'new-temporary-chat', aliases: ['incognito'] },
  { name: 'model', group: 'model', command: 'choose-model', hint: '[name]' },
  { name: 'think', group: 'model', command: 'choose-thinking', hint: '<level>', aliases: ['effort', 'reasoning'] },
  // With nothing after it, the next mode, as ⇧⇥ goes round them in Claude Code.
  { name: 'mode', group: 'model', command: 'next-mode', title: 'Change mode', hint: '<ask|edits|plan|full>' },
  { name: 'plan', group: 'model', command: 'mode-plan' },
  { name: 'persona', group: 'model', command: 'choose-persona', hint: '[name]' },
  { name: 'shape', group: 'model', command: 'choose-shape' },
  { name: 'system', group: 'model', command: 'edit-system-prompt' },
  // Chat info, which shows where the tokens go, as Claude Code's /context does.
  { name: 'context', group: 'model', command: 'chat-info' },
  { name: 'usage', group: 'model', command: 'open-usage', aliases: ['cost', 'status'] },
  { name: 'tools', group: 'model', command: 'choose-chat-tools' },
  // Your MCP servers, how each is doing and its tools (9.6), as Claude Code's /mcp shows them.
  { name: 'mcp', group: 'model', title: 'MCP servers…' },
  { name: 'skills', group: 'model', title: 'Skills…' },
  { name: 'web', group: 'model', command: 'toggle-web-search', aliases: ['search'] },
  // Settings → Memory. Claude Code's /memory edits CLAUDE.md, so this isn't a switch.
  { name: 'memory', group: 'model', title: 'Memory…' },
  { name: 'diff', group: 'project', command: 'review-changes' },
  // Done by whoever works in the chat (shared/review.ts): Claude Code's own, Codex's own review, or
  // pockagent's prompt with the changes attached. Each sends a message, so the composer runs them.
  {
    name: 'code-review',
    group: 'project',
    title: 'Review the changes for bugs',
    hint: '[what to look at]',
    aliases: ['review'],
    why: reviewWhy,
  },
  {
    name: 'security-review',
    group: 'project',
    title: 'Review the changes for security',
    hint: '[what to look at]',
    aliases: ['security'],
    why: reviewWhy,
  },
  // It writes the project's instructions file, so only an agent that works in the folder can.
  {
    name: 'init',
    group: 'project',
    title: 'Write the project’s instructions for agents',
    aliases: ['agents.md', 'claude.md'],
    why: (ctx) => reviewWhy(ctx) ?? (ctx.harness ? null : 'only Claude Code or Codex working in the project can'),
  },
  { name: 'undo', group: 'project', command: 'undo-changes', aliases: ['rewind'] },
  { name: 'project', group: 'project', command: 'link-folder', hint: '[name]' },
  // Not /branch, which forks the chat in Claude Code.
  { name: 'switch', group: 'project', command: 'switch-branch', hint: '[branch]', aliases: ['checkout'] },
  { name: 'pull', group: 'project', command: 'pull-branch' },
  { name: 'worktrees', group: 'project', command: 'worktrees' },
  { name: 'open', group: 'project', command: 'open-folder-in', hint: '[app]', aliases: ['ide'] },
  // Not /find, which reads as ⌘F.
  { name: 'file', group: 'project', command: 'find-file', hint: '<name>' },
  { name: 'help', group: 'app', command: 'show-shortcuts', title: '/ commands and keyboard shortcuts…' },
  { name: 'settings', group: 'app', command: 'open-settings', hint: '[words]', aliases: ['config', 'preferences'] },
  { name: 'theme', group: 'app', command: 'choose-theme' },
  { name: 'inspector', group: 'app', command: 'open-inspector' },
  { name: 'bug', group: 'app', command: 'report-problem', aliases: ['feedback'] },
  { name: 'background', group: 'app', command: 'background-task', hint: '<prompt>' },
]

/** The built-in called `name`, or one of its aliases: `/cost` is /usage. */
export const slashBuiltin = (name: string): SlashBuiltin | undefined =>
  SLASH_BUILTINS.find((b) => b.name === name) ?? SLASH_BUILTINS.find((b) => b.aliases?.includes(name))

/** The ⌘K command a built-in runs right now, or null for one that only opens Settings. */
export const slashCommandId = (builtin: SlashBuiltin, ctx: CommandContext): CommandId | null =>
  typeof builtin.command === 'function' ? builtin.command(ctx) : (builtin.command ?? null)

/** It needs text after it (`/rename <title>`), so picking it waits for you to type it. */
export const takesText = (builtin: SlashBuiltin): boolean => !!builtin.hint?.startsWith('<')

/**
 * Why a built-in can't run now, as its ⌘K command says it ("wait for the reply to finish"), or
 * null when it can.
 */
export function slashUnavailable(builtin: SlashBuiltin, ctx: CommandContext): string | null {
  if (builtin.why) return builtin.why(ctx)
  const id = slashCommandId(builtin, ctx)
  const command = id && findCommand(id)
  if (!command || commandApplies(command, ctx)) return null
  return command.why?.(ctx) ?? 'it doesn’t apply here'
}

/** What the menu calls a built-in now: its ⌘K command's label, unless it has its own. */
export function slashTitle(builtin: SlashBuiltin, ctx: CommandContext | null): string {
  if (builtin.title) return builtin.title
  const id = ctx ? slashCommandId(builtin, ctx) : typeof builtin.command === 'string' ? builtin.command : null
  const command = id ? findCommand(id) : undefined
  return command ? (ctx ? commandLabel(command, ctx) : command.title) : builtin.name
}

export type SlashItem =
  | { kind: 'builtin'; builtin: SlashBuiltin; name: string; title: string }
  | { kind: 'prompt'; prompt: SavedPrompt; name: string; title: string }
  /** Picking one writes `$name`, as the `$` menu does, so the model gets its instructions (9.8). */
  | { kind: 'skill'; skill: Pick<SkillInfo, 'id' | 'name' | 'description'>; name: string; title: string }
  /** A plugin's command (9.9): picking it waits for what you type after it. */
  | { kind: 'command'; command: SlashCommand; name: string; title: string }
  /** Claude Code's own command, in a chat it works in: it goes as you type it, and Claude Code runs it. */
  | { kind: 'harness'; command: HarnessCommand; name: string; title: string }

/** The menu's sections: what you've used lately, then each kind under its heading. */
export type SlashHeading =
  'Recent' | (typeof SLASH_GROUPS)[SlashGroup] | 'Your prompts' | 'Plugins' | 'Claude Code' | 'Skills'

/** The heading an item goes under before you type. */
export const slashHeading = (item: SlashItem): SlashHeading =>
  item.kind === 'builtin'
    ? SLASH_GROUPS[item.builtin.group]
    : item.kind === 'prompt'
      ? 'Your prompts'
      : item.kind === 'command'
        ? 'Plugins'
        : item.kind === 'harness'
          ? 'Claude Code'
          : 'Skills'

/** What `/` picks are kept by (shared/frecency.ts), for the menu's Recent. */
export const slashPickKey = (item: SlashItem): string => `slash:${item.kind}:${item.name}`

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

/** What the menu is made from. Every part can be left out. */
export interface SlashSources {
  prompts?: SavedPrompt[]
  skills?: Pick<SkillInfo, 'id' | 'name' | 'description'>[]
  commands?: SlashCommand[]
  harness?: HarnessCommand[]
  /** Where you are, so the menu lists only the built-ins that can run now; null lists them all. */
  ctx?: CommandContext | null
  /** How much you've picked each lately (`slashPickKey`), which breaks ties once you type. */
  rank?: (key: string) => number
}

/**
 * Whether one of the built-ins' names goes to something of yours when typed in full: a plugin's
 * command, or a Claude Code command that isn't one of its own (yours or the folder's
 * `/status`). Then `/name` goes as typed, and the built-in runs from the menu.
 */
export const typedGoesElsewhere = (name: string, from: Pick<SlashSources, 'commands' | 'harness'>): boolean =>
  !!from.commands?.some((c) => c.slash === name) || !!from.harness?.some((c) => !c.builtin && c.name === name)

/**
 * The menu for `query`, best match first: the built-ins, your prompts, the commands, then skills.
 * A skill goes above a command only when it matches better. A saved prompt, plugin command or
 * Claude Code command of yours with a built-in's name keeps its row, with the built-in below it.
 * Claude Code's own with a built-in's name or alias (`/cost`) is left out: typed, ours runs.
 */
export function slashItems(query: string, from: SlashSources = {}): SlashItem[] {
  const { prompts = [], skills = [], commands = [], harness = [], ctx = null, rank } = from
  const taken = new Set([
    ...prompts.map((p) => p.name.toLowerCase()),
    ...commands.map((c) => c.slash),
    ...harness.filter((c) => !c.builtin).map((c) => c.name),
  ])
  const builtins = SLASH_BUILTINS.filter((b) => !ctx || !slashUnavailable(b, ctx)).map((builtin) => ({
    kind: 'builtin' as const,
    builtin,
    name: builtin.name,
    title: slashTitle(builtin, ctx),
  }))
  const items: SlashItem[] = [
    ...builtins.filter((b) => !taken.has(b.name)),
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
    // Claude Code lists its skills and plugins' commands too, which are here already as ours.
    ...harness
      .filter(
        (command) =>
          !(command.builtin && slashBuiltin(command.name)) &&
          !skills.some((skill) => skill.name === command.name) &&
          !commands.some((c) => c.slash === command.name || `${c.plugin}:${c.name}` === command.name),
      )
      .map((command) => ({
        kind: 'harness' as const,
        command,
        name: command.name,
        title: oneLine(command.description),
      })),
    // Below what has its name, so a tie goes to that.
    ...builtins.filter((b) => taken.has(b.name)),
    ...skills.map((skill) => ({ kind: 'skill' as const, skill, name: skill.name, title: oneLine(skill.description) })),
  ]
  // Typed words can run together after a slash (`/codereview`), so match the name without spaces
  // too; each on a line of its own, as a built-in's aliases are, so a whole name counts as one.
  const sorted = fuzzySort(
    items,
    query,
    (item) =>
      [item.name, item.name.replace(/\s+/g, ''), ...(item.kind === 'builtin' ? (item.builtin.aliases ?? []) : [])]
        .filter(Boolean)
        .join('\n'),
    rank && query.trim() ? (item) => rank(slashPickKey(item)) : undefined,
  )
  // A name typed in full comes first (`/cost` is /usage, not the skill /cost-audit).
  const typed = query.trim().toLowerCase()
  const exact = (item: SlashItem): boolean =>
    item.name.toLowerCase() === typed || (item.kind === 'builtin' && !!item.builtin.aliases?.includes(typed))
  return [...sorted.filter(exact), ...sorted.filter((item) => !exact(item))]
}

/** How many of what you've used lately go above the headings. */
const RECENT = 3

/**
 * The menu in sections: before you type, up to three you've picked lately, then each kind under
 * its heading (a recent one isn't listed twice); once you type, one list, best match first.
 */
export function slashSections(
  items: SlashItem[],
  query: string,
  rank: (key: string) => number = () => 0,
): { heading: SlashHeading | null; items: SlashItem[] }[] {
  if (query.trim()) return items.length ? [{ heading: null, items }] : []
  const recent = items
    .map((item) => ({ item, score: rank(slashPickKey(item)) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, RECENT)
    .map((r) => r.item)
  const sections: { heading: SlashHeading | null; items: SlashItem[] }[] = recent.length
    ? [{ heading: 'Recent', items: recent }]
    : []
  for (const item of items) {
    if (recent.includes(item)) continue
    const heading = slashHeading(item)
    const section = sections.find((s) => s.heading === heading)
    if (section) section.items.push(item)
    else sections.push({ heading, items: [item] })
  }
  return sections
}
