import { describe, expect, it } from 'vitest'
import {
  extraKeys,
  isExtraKey,
  keyNameProblem,
  keySlug,
  newKeyId,
  otherKey,
  providerKind,
  providerLabel,
  withoutField,
  type KeyAccounts,
} from './accounts'
import type { ProviderInfo } from './types'

const anthropic: ProviderInfo = {
  id: 'anthropic',
  name: 'Anthropic · Personal',
  logo: { d: '' },
  kindName: 'Anthropic',
  keyName: 'Personal',
  billing: 'per-token',
  auth: 'api-key',
  keyUrl: '',
  keyPlaceholder: '',
  connected: true,
  status: null,
  models: [],
}

describe('several keys for one provider', () => {
  it('knows a key’s provider', () => {
    expect(providerKind('anthropic~work')).toBe('anthropic')
    expect(providerKind('anthropic')).toBe('anthropic')
    expect(isExtraKey('anthropic~work')).toBe(true)
    expect(isExtraKey('claude-code')).toBe(false)
  })

  it('lists the extra keys you have, not removed ones', () => {
    const accounts: KeyAccounts = {
      anthropic: { name: 'Personal' },
      'anthropic~work': { name: 'Work' },
      'anthropic~old': { name: 'Old', removed: true },
      'openai~work': { name: 'Work' },
    }
    expect(extraKeys(accounts, 'anthropic')).toEqual(['anthropic~work'])
  })

  it('makes an ID from the name, giving a removed key’s back and never another’s', () => {
    expect(newKeyId('anthropic', ' Work Stuff! ', {})).toBe('anthropic~work-stuff')
    expect(newKeyId('anthropic', '日本', {})).toBe('anthropic~key')
    // Its chats come back with it.
    expect(newKeyId('anthropic', 'work', { 'anthropic~work': { name: 'Work', removed: true } })).toBe('anthropic~work')
    // Renamed to Office, then removed: a new Work doesn't take its chats.
    expect(newKeyId('anthropic', 'Work', { 'anthropic~work': { name: 'Office', removed: true } })).toBe(
      'anthropic~work-2',
    )
    expect(newKeyId('anthropic', 'Office', { 'anthropic~work': { name: 'Office', removed: true } })).toBe(
      'anthropic~work',
    )
  })

  it('checks a name', () => {
    const accounts: KeyAccounts = { anthropic: { name: 'Personal' }, 'anthropic~work': { name: 'Work' } }
    expect(keyNameProblem(' ', 'anthropic', accounts)).toBe('Give the key a name, like Work.')
    expect(keyNameProblem('x'.repeat(31), 'anthropic', accounts)).toBe('Keep the name to 30 characters.')
    expect(keyNameProblem('personal', 'anthropic', accounts)).toBe('You have a key called personal already.')
    expect(keyNameProblem('Work', 'anthropic', accounts, 'anthropic~work')).toBeNull()
    expect(keyNameProblem('Work', 'openai', accounts)).toBeNull()
    expect(keyNameProblem('', 'claude-code', {}, undefined, 'login')).toBe('Give the login a name, like Work.')
    expect(keySlug(' Work Stuff! ')).toBe('work-stuff')
  })

  it('names a key you’ve removed from its provider', () => {
    const accounts: KeyAccounts = { 'anthropic~work': { name: 'Work', removed: true } }
    expect(providerLabel('anthropic', [anthropic], accounts)).toBe('Anthropic · Personal')
    expect(providerLabel('anthropic~work', [anthropic], accounts)).toBe('Anthropic · Work (removed)')
    expect(providerLabel('anthropic~gone', [anthropic], {})).toBe('Anthropic · gone (removed)')
    // A removed Claude Code login (8.16b), its first login named.
    const claudeCode: ProviderInfo = {
      id: 'claude-code',
      name: 'Claude Code · Personal',
      logo: { d: '' },
      kindName: 'Claude Code',
      billing: 'plan',
      auth: 'cli',
      about: '',
      connected: true,
      status: null,
      models: [],
    }
    expect(providerLabel('claude-code~work', [claudeCode], { 'claude-code~work': { name: 'Work' } })).toBe(
      'Claude Code · Work (removed)',
    )
  })

  it('tells two keys of one provider apart from two providers', () => {
    expect(otherKey({ providerId: 'anthropic', modelId: 'a' }, { providerId: 'anthropic~work', modelId: 'a' })).toBe(
      true,
    )
    expect(otherKey({ providerId: 'anthropic', modelId: 'a' }, { providerId: 'openai', modelId: 'a' })).toBe(false)
    expect(otherKey({ providerId: 'anthropic', modelId: 'a' }, { providerId: 'anthropic', modelId: 'b' })).toBe(false)
  })

  it('drops one of a key’s settings', () => {
    expect(withoutField({ name: 'Work', removed: true }, 'removed')).toEqual({ name: 'Work' })
    expect(withoutField(undefined, 'limit')).toEqual({})
  })
})
