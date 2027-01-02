import { providerKind } from './accounts'
import { CHAT_TOOLS } from './chat-tools'
import { HAND_OFF_TOOL } from './hand-offs'
import { MAKE_IMAGE_TOOL } from './made-images'
import type { ModelRef, ProviderInfo } from './types'

/**
 * Which tools a model gets (12.22): set once for a provider, with a model able to differ, and
 * turned on or off for one chat over that. The tools come in groups, as Settings → Tools and ⌘K
 * show them. A chat's choice wins, then its model's, then its provider's, then the default: every
 * group on, but models on this Mac (Ollama, LM Studio) start with none, since small models call
 * tools badly and the tools' definitions take a big share of their window. Search follows the Web
 * search setting until a provider or model says otherwise. See docs/concepts/tools.md.
 */

export const TOOL_GROUP_IDS = [
  'search',
  'pages',
  'code',
  'images',
  'memory',
  'chats',
  'workers',
  'mac',
  'mcp',
  'skills',
] as const
export type ToolGroup = (typeof TOOL_GROUP_IDS)[number]

export const TOOL_GROUPS: { id: ToolGroup; name: string; about: string }[] = [
  { id: 'search', name: 'Web search', about: 'The provider’s own search' },
  { id: 'pages', name: 'Read pages', about: 'Reads a link, asking per site' },
  { id: 'code', name: 'Run code', about: 'Python and JavaScript, in a sandbox' },
  { id: 'images', name: 'Make images', about: 'Pictures from OpenAI, Gemini or SpaceXSI, when you ask' },
  { id: 'memory', name: 'Memory', about: 'Adds to what pockagent remembers' },
  { id: 'chats', name: 'Your chats', about: 'Starts a chat from this one, finds and reads others, marks them done' },
  { id: 'workers', name: 'Hand off', about: 'Hands work to workers with a context of their own, several at once' },
  { id: 'mac', name: 'Mac tools', about: 'Calendar, reminders, shortcuts, links and apps' },
  { id: 'mcp', name: 'MCP servers', about: 'The tools of the servers you added' },
  { id: 'skills', name: 'Skills', about: 'Loads a skill when a task needs it' },
]

/** On or off for each group, where it differs from what it'd be otherwise. */
export type ToolChoices = Partial<Record<ToolGroup, boolean>>

/** Settings' choices: by provider ID, and by `providerId/modelId` for a model that differs. */
export type ModelTools = Record<string, ToolChoices>

/** The key a model's own choices are kept under. */
export const modelKey = (model: ModelRef): string => `${model.providerId}/${model.modelId}`

/** Providers whose models run on this Mac, which start with no tools of ours. */
export const LOCAL_KINDS = ['ollama', 'lm-studio']

/**
 * The harnesses: their tools are their own, and in plain chat only search (and Claude Code's page
 * reading). Both also get the tools for your chats and make_image (Codex since 15.12).
 */
const HARNESS_KINDS = ['claude-code', 'codex']

const MAC_TOOLS = [
  'calendar_events',
  'add_calendar_event',
  'list_reminders',
  'add_reminder',
  'list_shortcuts',
  'run_shortcut',
  'open_link',
  'open_app',
]

/** The group a tool of ours is in, or null for one that always goes with tools (documents, Mock's). */
export function groupOf(tool: { name: string; server?: string }): ToolGroup | null {
  if (tool.server) return 'mcp'
  if (tool.name === 'fetch_page') return 'pages'
  if (tool.name === 'run_code') return 'code'
  if (tool.name === MAKE_IMAGE_TOOL) return 'images'
  if (tool.name === 'remember') return 'memory'
  if (tool.name === 'skill') return 'skills'
  if (tool.name === HAND_OFF_TOOL) return 'workers'
  if (CHAT_TOOLS.includes(tool.name)) return 'chats'
  return MAC_TOOLS.includes(tool.name) ? 'mac' : null
}

/** What a provider gives its models for `group`, unless one says otherwise: its choice, or the default. */
export function providerHas(
  group: ToolGroup,
  providerId: string,
  settings: { modelTools: ModelTools; webSearch: boolean },
): boolean {
  const said = settings.modelTools[providerId]?.[group]
  if (said !== undefined) return said
  if (group === 'search') return settings.webSearch
  return !LOCAL_KINDS.includes(providerKind(providerId))
}

/** What a model has for `group` before any chat says: its own choice, or its provider's. */
export function modelHas(
  group: ToolGroup,
  model: ModelRef,
  settings: { modelTools: ModelTools; webSearch: boolean },
): boolean {
  return settings.modelTools[modelKey(model)]?.[group] ?? providerHas(group, model.providerId, settings)
}

/** Whether `model` uses `group` in a chat: the chat's choice (the Web toggle for search) over the model's. */
export function chatHas(
  group: ToolGroup,
  model: ModelRef,
  settings: { modelTools: ModelTools; webSearch: boolean },
  chat?: { tools?: ToolChoices; webSearch?: boolean | null } | null,
): boolean {
  const said = group === 'search' ? chat?.webSearch : chat?.tools?.[group]
  return said ?? modelHas(group, model, settings)
}

/**
 * Why a provider's model can't have `group` at all, for a greyed chip, or null when it can: a
 * provider with no web search; a harness, whose tools are its own; a provider or model that calls
 * no tools.
 */
export function groupBlocked(
  group: ToolGroup,
  provider: Pick<ProviderInfo, 'id' | 'name' | 'webSearch' | 'clientTools'>,
  model?: { capabilities?: { tools?: boolean } },
): string | null {
  const kind = providerKind(provider.id)
  if (group === 'search') return provider.webSearch ? null : `${provider.name} has no web search of its own`
  if (HARNESS_KINDS.includes(kind)) {
    if (group === 'pages' && kind === 'claude-code') return null
    // They take them, make_image (14.6) and hand_off, through an MCP server of pockagent's (Codex: 15.12).
    if (group === 'chats' || group === 'images' || group === 'workers') return null
    return `${provider.name} uses its own tools, in a chat that works in a project`
  }
  if (provider.clientTools === false) return `${provider.name} can’t use tools`
  if (model?.capabilities?.tools === false) return 'This model calls no tools, models.dev says'
  return null
}
