import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CallIds,
  bypassOff,
  claudeEditsGo,
  claudeEnv,
  editGoes,
  editsGo,
  editsOnlyHook,
  forkAsksHook,
  ourServer,
  signInUrl,
  sessionOptions,
  tooOld,
} from './cli'
import { EDITS_ONLY_OTHER_FILE, EDITS_ONLY_REFUSED } from '../work'

describe('signInUrl', () => {
  it('finds the sign-in page in what `claude auth login` prints', () => {
    const url = 'https://claude.ai/oauth/authorize?code=true&state=abc'
    expect(signInUrl('Opening browser to sign in…\n')).toBeNull()
    expect(signInUrl(`Opening browser to sign in…\nIf the browser didn't open, visit: ${url}\nPaste code`)).toBe(url)
  })

  it('takes the page out of a terminal link', () => {
    const url = 'https://claude.ai/oauth/authorize?state=abc'
    const link = `\x1b]8;;${url}\x07${url}\x1b]8;;\x07`
    expect(signInUrl(`If the browser didn't open, visit: ${link}\n`)).toBe(url)
  })
})

describe('claudeEnv', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('leaves out an API key and the Claude Code session pockagent was started from', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-key')
    vi.stubEnv('CLAUDECODE', '1')
    vi.stubEnv('CLAUDE_CODE_ENTRYPOINT', 'cli')
    vi.stubEnv('CLAUDE_CODE_SESSION_ID', 'abc')
    vi.stubEnv('CLAUDE_CODE_MESSAGING_SOCKET', '/tmp/socket')
    vi.stubEnv('CLAUDE_EFFORT', 'low')
    vi.stubEnv('CLAUDE_CODE_MAX_OUTPUT_TOKENS', '1000')
    const env = claudeEnv('/opt/homebrew/bin/claude', '/Users/me/.claude-work')
    for (const name of [
      'ANTHROPIC_API_KEY',
      'CLAUDECODE',
      'CLAUDE_CODE_ENTRYPOINT',
      'CLAUDE_CODE_SESSION_ID',
      'CLAUDE_CODE_MESSAGING_SOCKET',
      'CLAUDE_EFFORT',
    ]) {
      expect(env[name], name).toBeUndefined()
    }
    // Your own settings for it stay.
    expect(env.CLAUDE_CODE_MAX_OUTPUT_TOKENS).toBe('1000')
    expect(env.CLAUDE_CONFIG_DIR).toBe('/Users/me/.claude-work')
    expect(env.PATH?.split(':')[0]).toBe('/opt/homebrew/bin')
  })
})

describe('editsGo (Liam’s list)', () => {
  let base: string
  let config: string
  let folder: string
  let managed: string
  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), 'pockagent-modes-'))
    config = join(base, 'config')
    folder = join(base, 'app')
    managed = join(base, 'managed-settings.json')
    mkdirSync(config)
    mkdirSync(join(folder, '.claude'), { recursive: true })
  })
  afterEach(() => rmSync(base, { recursive: true, force: true }))
  const set = (file: string, permissions: Record<string, string>): void =>
    writeFileSync(file, JSON.stringify({ permissions }))
  const goes = (trusted: boolean, edits?: 'ask' | 'allow'): Promise<boolean> =>
    editsGo(config, { folder, ...(edits && { edits }) }, trusted, managed)

  it('asks with no settings, and goes as Claude Code’s own default mode says', async () => {
    expect(await goes(true)).toBe(false)
    for (const [mode, go] of [
      ['acceptEdits', true],
      ['bypassPermissions', true],
      ['plan', false],
      ['auto', false],
      ['default', false],
    ] as const) {
      set(join(config, 'settings.json'), { defaultMode: mode })
      expect(await goes(false), mode).toBe(go)
    }
  })

  it('reads the folder’s settings over yours only once it’s trusted, and an organisation’s over both', async () => {
    set(join(config, 'settings.json'), { defaultMode: 'acceptEdits' })
    set(join(folder, '.claude', 'settings.json'), { defaultMode: 'default' })
    expect(await goes(false)).toBe(true)
    expect(await goes(true)).toBe(false)
    set(join(folder, '.claude', 'settings.local.json'), { defaultMode: 'acceptEdits' })
    expect(await goes(true)).toBe(true)
    set(managed, { defaultMode: 'default' })
    expect(await goes(true)).toBe(false)
  })

  it('doesn’t count bypassPermissions when an organisation turned it off', async () => {
    set(join(config, 'settings.json'), { defaultMode: 'bypassPermissions' })
    set(managed, { disableBypassPermissionsMode: 'disable' })
    expect(await goes(false)).toBe(false)
  })

  it('turns Full access off where a settings file turns bypassPermissions off, the folder’s once trusted', async () => {
    expect(await bypassOff(config, folder, true, managed)).toBe(false)
    set(join(folder, '.claude', 'settings.json'), { disableBypassPermissionsMode: 'disable' })
    expect(await bypassOff(config, folder, false, managed)).toBe(false)
    expect(await bypassOff(config, folder, true, managed)).toBe(true)
    set(managed, { disableBypassPermissionsMode: 'disable' })
    expect(await bypassOff(config, folder, false, managed)).toBe(true)
  })

  it('does as Settings says when it isn’t left to Claude Code', async () => {
    set(managed, { defaultMode: 'acceptEdits' })
    expect(await goes(true, 'ask')).toBe(false)
    set(managed, { defaultMode: 'default' })
    expect(await goes(true, 'allow')).toBe(true)
  })
})

describe('claudeEditsGo (the mode button’s Default)', () => {
  let config: string
  let folder: string
  beforeEach(() => {
    config = mkdtempSync(join(tmpdir(), 'pockagent-default-mode-'))
    folder = join(config, 'app')
    mkdirSync(join(folder, '.claude'), { recursive: true })
  })
  afterEach(() => rmSync(config, { recursive: true, force: true }))

  it('goes as your settings say, and the folder’s once you trusted it in Claude Code', async () => {
    expect(await claudeEditsGo({ folder: config }, folder)).toBe(false)
    writeFileSync(join(config, 'settings.json'), JSON.stringify({ permissions: { defaultMode: 'acceptEdits' } }))
    expect(await claudeEditsGo({ folder: config }, folder)).toBe(true)
    writeFileSync(join(folder, '.claude', 'settings.json'), JSON.stringify({ permissions: { defaultMode: 'default' } }))
    expect(await claudeEditsGo({ folder: config }, folder)).toBe(true)
    writeFileSync(
      join(config, '.claude.json'),
      JSON.stringify({ projects: { [folder]: { hasTrustDialogAccepted: true } } }),
    )
    expect(await claudeEditsGo({ folder: config }, folder)).toBe(false)
  })
})

describe('editGoes (Liam’s list)', () => {
  let folder: string
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'pockagent-edit-'))
  })
  afterEach(() => rmSync(folder, { recursive: true, force: true }))
  const file = (name: string) => ({ file_path: join(folder, name) })

  it('lets its edit tools’ edits in the folder go', () => {
    for (const tool of ['Edit', 'MultiEdit', 'Write']) expect(editGoes(tool, file('a.ts'), {}, folder), tool).toBe(true)
    expect(editGoes('NotebookEdit', { notebook_path: join(folder, 'a.ipynb') }, {}, folder)).toBe(true)
    expect(editGoes('Bash', { command: 'touch a.ts' }, {}, folder)).toBe(false)
    expect(editGoes('Write', file('.claude/settings.json'), {}, folder)).toBe(false)
  })

  it('asks when Claude Code says a person must: an ask rule of yours matched, or the ask defaults to no', () => {
    const rule = { source: 'userSettings', toolName: 'Edit', ruleContent: 'src/secrets/**' }
    expect(editGoes('Edit', file('src/secrets/key.ts'), { matchedAskRule: rule }, folder)).toBe(false)
    expect(editGoes('Write', file('a.ts'), { defaultToNo: true }, folder)).toBe(false)
  })
})

describe('our tools as an MCP server inside pockagent', () => {
  it('serves tools of ours that have a zod schema, and none without any', async () => {
    const { z } = await import('zod')
    const tool = {
      name: 'find_chats',
      description: 'Finds chats.',
      inputSchema: z.object({ query: z.string() }),
      needsApproval: false,
      execute: async () => 'No chats found.',
    }
    const server = ourServer([tool], new AbortController().signal)
    expect(server).toMatchObject({ type: 'sdk', name: 'pockagent' })
    expect(ourServer([], new AbortController().signal)).toBeNull()
  })
})

describe('tooOld (14.3)', () => {
  it('says to update Claude Code when it can’t read your MCP servers', () => {
    // As the Agent SDK 0.3.354 said it to Claude Code 2.1.319 (seen in a scratch run).
    const sdk = new Error(
      'This Claude Code (version 2.1.319) is too old to read MCP servers over stdin, which is how this SDK sends them by default, so the session was ended and no further prompt was sent.',
    )
    expect((tooOld(sdk) as Error).message).toMatch(/^Your Claude Code is too old for your MCP servers\. Update it/)
    // One older still, which doesn't know the flag (the SDK's other message for it).
    const older = new Error(
      'Claude Code process exited with code 1. This SDK sends MCP servers over stdin by default (--await-initialize), which needs Claude Code 2.1.326 or newer: update the Claude Code you start.',
    )
    expect((tooOld(older) as Error).message).toMatch(/^Your Claude Code is too old for your MCP servers/)
    const other = new Error('Something else.')
    expect(tooOld(other)).toBe(other)
  })
})

describe('editsOnlyHook (15.9)', () => {
  it('lets reading go, and editing the files in conflict, and refuses the rest, commands and our tools too', () => {
    const files = ['/repo/a.ts']
    for (const tool of ['Read', 'Grep', 'Glob']) expect(editsOnlyHook({ tool_name: tool }, files)).toEqual({})
    for (const tool of ['Edit', 'MultiEdit', 'Write'])
      expect(editsOnlyHook({ tool_name: tool, tool_input: { file_path: 'a.ts' }, cwd: '/repo' }, files)).toEqual({})
    // Any other file, gitignored ones too (15.9 review).
    for (const file_path of ['/repo/.env', '/repo/node_modules/.bin/vitest', '/repo/b.ts'])
      expect(editsOnlyHook({ tool_name: 'Write', tool_input: { file_path }, cwd: '/repo' }, files)).toEqual({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: EDITS_ONLY_OTHER_FILE,
        },
      })
    for (const tool of ['Bash', 'Agent', 'WebFetch', 'mcp__pockagent__start_chat'])
      expect(editsOnlyHook({ tool_name: tool }, files)).toEqual({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: EDITS_ONLY_REFUSED,
        },
      })
  })
})

describe('forkAsksHook (end review of Phase 15)', () => {
  it('lets reading a fork’s code go, and asks before anything else, our tools too', () => {
    for (const tool of ['Read', 'Glob', 'Grep', 'LS', 'NotebookRead', 'TodoWrite'])
      expect(forkAsksHook({ tool_name: tool })).toEqual({})
    for (const tool of ['Bash', 'Edit', 'Write', 'mcp__pockagent__merge_when_green'])
      expect(forkAsksHook({ tool_name: tool })).toMatchObject({
        hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask' },
      })
  })
})

describe('sessionOptions', () => {
  it('carries on the chat’s session, and saves it', () => {
    expect(sessionOptions({ sessionId: 's1' })).toEqual({ persistSession: true, resume: 's1' })
    expect(sessionOptions({ sessionId: null })).toEqual({ persistSession: true })
  })

  it('answers a side question in a fork of it saved nowhere', () => {
    expect(sessionOptions({ sessionId: 's1', aside: true })).toEqual({
      persistSession: false,
      resume: 's1',
      forkSession: true,
    })
  })
})

describe('CallIds', () => {
  it('gives each of our calls the ID its hook noted, telling calls at once apart by their input', async () => {
    const ids = new CallIds()
    ids.note('hand_off', { task: 'A' }, 'toolu_a')
    ids.note('hand_off', { task: 'B' }, 'toolu_b')
    expect(await ids.take('hand_off', { task: 'B' })).toBe('toolu_b')
    expect(await ids.take('hand_off', { task: 'A' })).toBe('toolu_a')
  })

  it('waits a moment for a hook that comes after, and goes without one that never does', async () => {
    const ids = new CallIds()
    const later = ids.take('hand_off', { task: 'A' })
    ids.note('hand_off', { task: 'A' }, 'toolu_a')
    expect(await later).toBe('toolu_a')
    expect(await ids.take('hand_off', { task: 'C' }, 10)).toBeUndefined()
  })

  it('matches an input whatever order its keys came in, and forgets one its request named', async () => {
    const ids = new CallIds()
    ids.note('hand_off', { task: 'A', model: 'Codex' }, 'toolu_a')
    ids.note('hand_off', { task: 'B' }, 'toolu_b')
    expect(await ids.take('hand_off', { model: 'Codex', task: 'A' })).toBe('toolu_a')
    ids.drop('hand_off', 'toolu_b')
    expect(await ids.take('hand_off', { task: 'B' }, 10)).toBeUndefined()
  })
})
