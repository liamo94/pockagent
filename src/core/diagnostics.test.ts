import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/settings'
import type { ProviderInfo } from '@shared/types'
import { formatDiagnostics } from './diagnostics'

describe('formatDiagnostics', () => {
  it('describes the app and its setup without anything private', () => {
    const text = formatDiagnostics({
      appVersion: '0.1.0',
      packaged: false,
      versions: { electron: '39.0.0', chrome: '142', node: '24' },
      os: 'macOS 26.2',
      arch: 'arm64',
      dataDir: '/Users/sam/Library/Application Support/pockagent',
      homeDir: '/Users/sam',
      providers: [
        {
          id: 'anthropic',
          name: 'Anthropic · Personal',
          auth: 'api-key',
          kindName: 'Anthropic',
          connected: true,
          status: 'sk-ant-…1234',
          models: [{}, {}],
        },
        { id: 'openai', name: 'OpenAI', auth: 'api-key', kindName: 'OpenAI', connected: false, status: '', models: [] },
        {
          id: 'anthropic~acme',
          name: 'Anthropic · Acme',
          auth: 'api-key',
          kindName: 'Anthropic',
          connected: true,
          status: '',
          models: [{}],
        },
        {
          id: 'claude-code~work',
          name: 'Claude Code · Work',
          auth: 'cli',
          kindName: 'Claude Code',
          connected: true,
          status: 'Signed in as sam@acme.com · Max plan',
          models: [{}],
        },
      ] as unknown as ProviderInfo[],
      settings: {
        ...DEFAULT_SETTINGS,
        systemPrompt: 'I am Sam and I live in Leeds.',
        defaultModel: { providerId: 'anthropic~acme', modelId: 'claude-sonnet-5' },
      },
      chatCount: 42,
    })

    expect(text).toContain('pockagent 0.1.0 (development)')
    expect(text).toContain('Data folder: ~/Library/Application Support/pockagent')
    expect(text).toContain('  Anthropic: connected, 2 models')
    expect(text).toContain('  OpenAI: not connected')
    expect(text).toContain('System prompt: set')
    expect(text).toContain(
      'Global shortcuts: toggle-window=Control+Alt+Space, focus-window=Control+Alt+F, quick-answer=Control+Alt+Q',
    )
    // The name you gave a key isn't in it (8.16a).
    expect(text).toContain('  Anthropic, another key: connected, 1 models')
    expect(text).toContain('Default model: anthropic/claude-sonnet-5, another key')
    // Nor a Claude Code login's, or who it's signed in as (8.16b).
    expect(text).toContain('  Claude Code, another login: connected, 1 models')
    expect(text).not.toMatch(/acme|personal/i)
    expect(text).not.toContain('Leeds')
    expect(text).not.toContain('sk-ant')
    expect(text).not.toContain('/Users/sam')
  })

  it('says what is missing, and only shortens a data folder inside your home folder', () => {
    const text = formatDiagnostics({
      appVersion: '0.1.0',
      packaged: true,
      versions: {},
      os: 'macOS 26.2',
      arch: 'arm64',
      dataDir: '/Users/samuel/pockagent',
      homeDir: '/Users/sam',
      providers: [],
      settings: { ...DEFAULT_SETTINGS, shortcuts: { 'toggle-window': '', 'new-chat': '' } },
      chatCount: 0,
    })

    expect(text).toContain('pockagent 0.1.0\n')
    expect(text).toContain('electron ?, chrome ?, node ?')
    expect(text).toContain('Data folder: /Users/samuel/pockagent')
    expect(text).toContain('Default model: none')
    expect(text).toContain('System prompt: none')
    expect(text).toContain('Global shortcuts: none')
  })
})
