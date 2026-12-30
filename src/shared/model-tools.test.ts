import { describe, expect, it } from 'vitest'
import { chatHas, groupBlocked, groupOf, modelHas, providerHas } from './model-tools'

const settings = { modelTools: {}, webSearch: true }
const sonnet = { providerId: 'anthropic', modelId: 'claude-sonnet' }
const llama = { providerId: 'ollama', modelId: 'llama3' }

describe('which tools a model gets (12.22)', () => {
  it('gives every group by default, but none of ours to a model on this Mac', () => {
    expect(modelHas('code', sonnet, settings)).toBe(true)
    expect(modelHas('code', llama, settings)).toBe(false)
    // Search follows the Web search setting.
    expect(modelHas('search', sonnet, { ...settings, webSearch: false })).toBe(false)
  })

  it('lets a model differ from its provider, and a chat from its model', () => {
    const chosen = {
      modelTools: { anthropic: { code: false }, 'anthropic/claude-sonnet': { code: true } },
      webSearch: true,
    }
    expect(providerHas('code', 'anthropic', chosen)).toBe(false)
    expect(modelHas('code', { providerId: 'anthropic', modelId: 'claude-haiku' }, chosen)).toBe(false)
    expect(modelHas('code', sonnet, chosen)).toBe(true)
    expect(chatHas('code', sonnet, chosen, { tools: { code: false } })).toBe(false)
    // A chat's search is the Web toggle.
    expect(chatHas('search', sonnet, chosen, { webSearch: false, tools: { search: true } })).toBe(false)
    expect(chatHas('mac', llama, settings, { tools: { mac: true } })).toBe(true)
  })

  it('puts each tool of ours in its group', () => {
    expect(groupOf({ name: 'fetch_page' })).toBe('pages')
    expect(groupOf({ name: 'run_shortcut' })).toBe('mac')
    expect(groupOf({ name: 'anything', server: 'github' })).toBe('mcp')
    expect(groupOf({ name: 'search_document' })).toBeNull()
    expect(groupOf({ name: 'start_chat' })).toBe('chats')
    expect(groupOf({ name: 'read_chat' })).toBe('chats')
    expect(groupOf({ name: 'make_image' })).toBe('images')
  })

  it('says why a model can’t have a group', () => {
    const apple = { id: 'apple', name: 'Apple Intelligence', clientTools: false as const }
    expect(groupBlocked('code', apple)).toBe('Apple Intelligence can’t use tools')
    expect(groupBlocked('search', apple)).toBe('Apple Intelligence has no web search of its own')
    const claude = { id: 'claude-code', name: 'Claude Code', webSearch: true as const }
    expect(groupBlocked('search', claude)).toBeNull()
    expect(groupBlocked('pages', claude)).toBeNull()
    expect(groupBlocked('code', claude)).toMatch(/its own tools/)
    // Both harnesses take the tools for your chats through pockagent's own MCP server (Codex: 15.12).
    expect(groupBlocked('chats', claude)).toBeNull()
    expect(groupBlocked('chats', { id: 'codex', name: 'Codex' })).toBeNull()
    expect(groupBlocked('code', { id: 'codex', name: 'Codex' })).toMatch(/its own tools/)
    // And make_image the same way (Review 2 of Phase 14: its chip said Claude Code couldn't, though it does).
    expect(groupBlocked('images', claude)).toBeNull()
    expect(groupBlocked('images', { id: 'codex', name: 'Codex' })).toBeNull()
    expect(groupBlocked('mac', { id: 'openrouter', name: 'OpenRouter' }, { capabilities: { tools: false } })).toMatch(
      /calls no tools/,
    )
  })
})
