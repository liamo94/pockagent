import { describe, expect, it } from 'vitest'
import { findCommand } from './commands'
import { BASE_CONTEXT } from './commands.fixture'
import {
  SLASH_BUILTINS,
  slashBuiltin,
  slashCommandId,
  slashItems,
  slashQuery,
  slashSections,
  slashTitle,
  slashUnavailable,
  takesText,
  typedGoesElsewhere,
  type SlashItem,
} from './slash-commands'
import type { Chat, Message, SavedPrompt } from './types'

const prompt = (name: string, text = ''): SavedPrompt => ({ id: name, name, text }) as SavedPrompt
const names = (items: SlashItem[]): string[] => items.map((i) => i.name)
const message = (role: Message['role']): Message =>
  ({ id: role, role, parts: [{ type: 'text', text: 'hi' }], status: 'complete' }) as Message

describe('slashQuery', () => {
  it('opens on a slash and one word at the start of the message', () => {
    expect(slashQuery('/')).toBe('')
    expect(slashQuery('/cod')).toBe('cod')
  })

  it('stays shut once there’s more than one word, or the slash is later on', () => {
    expect(slashQuery('/code review')).toBeNull()
    expect(slashQuery('see src/core')).toBeNull()
    expect(slashQuery(' /model')).toBeNull()
    expect(slashQuery('')).toBeNull()
  })
})

describe('slashItems', () => {
  const prompts = [prompt('Code review', 'Review this\ncode.'), prompt('Explain')]

  it('lists the built-ins, then your prompts, until you type', () => {
    const items = slashItems('', { prompts })
    expect(names(items).slice(0, 5)).toEqual(['new', 'compact', 'btw', 'clear', 'fork'])
    expect(names(items).slice(-2)).toEqual(['Code review', 'Explain'])
    expect(items).toHaveLength(SLASH_BUILTINS.length + 2)
    expect(items.at(-2)!.title).toBe('Review this code.')
  })

  it('matches prompts by name, with or without the spaces', () => {
    // Then the built-in /code-review, which matches too.
    expect(names(slashItems('codereview', { prompts }))).toEqual(['Code review', 'code-review'])
    expect(names(slashItems('code', { prompts })).slice(0, 2)).toEqual(['code-review', 'Code review'])
    expect(names(slashItems('mod', { prompts })).slice(0, 2)).toEqual(['model', 'mode'])
    expect(slashItems('zzz', { prompts })).toEqual([])
  })

  it('finds a built-in by the name Claude Code or Codex gives it', () => {
    expect(names(slashItems('cost'))[0]).toBe('usage')
    // Typed in full, above a skill whose name starts with it.
    const skill = { id: 'claude-code:cost-audit', name: 'cost-audit', description: 'Audit' }
    expect(names(slashItems('cost', { skills: [skill] }))).toEqual(['usage', 'cost-audit'])
    expect(slashBuiltin('cost')?.name).toBe('usage')
    expect(slashBuiltin('usage')?.name).toBe('usage')
    expect(slashBuiltin('nope')).toBeUndefined()
  })

  it('names each built-in once, its aliases included', () => {
    const all = SLASH_BUILTINS.flatMap((b) => [b.name, ...(b.aliases ?? [])])
    expect(new Set(all).size).toBe(all.length)
    for (const b of SLASH_BUILTINS) if (typeof b.command === 'string') expect(findCommand(b.command)).toBeDefined()
  })

  it('lists only the built-ins that can run now, saying why the rest can’t', () => {
    const chat = { id: 'c', pinned: null, archivedAt: null, temporary: false, tags: [] } as unknown as Chat
    const busy = { ...BASE_CONTEXT, chat, busy: true, messages: [message('user'), message('assistant')] }
    expect(names(slashItems('stop', { ctx: busy }))).toContain('stop')
    expect(names(slashItems('compact', { ctx: busy }))).not.toContain('compact')
    expect(slashUnavailable(slashBuiltin('compact')!, busy)).toBe('wait for the reply to finish')
    expect(names(slashItems('stop', { ctx: BASE_CONTEXT }))).not.toContain('stop')
    expect(slashUnavailable(slashBuiltin('mcp')!, BASE_CONTEXT)).toBeNull()
  })

  it('runs the ⌘K command that fits the chat: /bookmark takes a bookmark off a bookmarked one', () => {
    const chat = { id: 'c', pinned: null, archivedAt: null, temporary: false, tags: [] } as unknown as Chat
    const bookmark = slashBuiltin('bookmark')!
    expect(slashCommandId(bookmark, { ...BASE_CONTEXT, chat })).toBe('bookmark-chat')
    expect(slashCommandId(bookmark, { ...BASE_CONTEXT, chat: { ...chat, pinned: 1 } })).toBe('remove-chat-bookmark')
    expect(slashTitle(bookmark, { ...BASE_CONTEXT, chat })).toBe('Bookmark chat')
  })

  it('waits for text only where a built-in needs it', () => {
    expect(takesText(slashBuiltin('rename')!)).toBe(true)
    expect(takesText(slashBuiltin('compact')!)).toBe(false)
    expect(takesText(slashBuiltin('fork')!)).toBe(false)
  })

  it('keeps a prompt or plugin command’s row when a built-in has its name, with the built-in below', () => {
    const plugin = { name: 'fork', description: 'Ours', body: 'x', slash: 'fork', plugin: 'mine' }
    const items = slashItems('new', { prompts: [prompt('new', 'My new thing')] })
    expect(items.slice(0, 2).map((i) => i.kind)).toEqual(['prompt', 'builtin'])
    expect(
      slashItems('fork', { commands: [plugin] })
        .slice(0, 2)
        .map((i) => i.kind),
    ).toEqual(['command', 'builtin'])
  })

  it('goes by what you’ve picked lately when matches tie', () => {
    const rank = (key: string): number => (key === 'slash:builtin:mode' ? 1 : 0)
    expect(names(slashItems('mod', { rank })).slice(0, 2)).toEqual(['mode', 'model'])
  })
})

describe('slashSections', () => {
  it('puts what you used lately above the headings, then each kind under its own', () => {
    const items = slashItems('', { prompts: [prompt('Explain')] })
    const rank = (key: string): number => (key === 'slash:builtin:diff' ? 2 : key === 'slash:prompt:Explain' ? 1 : 0)
    const sections = slashSections(items, '', rank)
    // Explain is your only prompt, and it's in Recent, so Your prompts has none left.
    expect(sections.map((s) => s.heading)).toEqual(['Recent', 'Chat', 'Model', 'Project', 'App'])
    expect(names(sections[0]!.items)).toEqual(['diff', 'Explain'])
    expect(names(sections.find((s) => s.heading === 'Project')!.items)).not.toContain('diff')
  })

  it('is one list once you type', () => {
    const items = slashItems('ren')
    expect(slashSections(items, 'ren')).toEqual([{ heading: null, items }])
    expect(slashSections([], 'zzz')).toEqual([])
  })
})

describe('Claude Code’s own commands in the menu', () => {
  it('lists them after the rest, leaving one a plugin of ours has the name of', () => {
    const plugin = { name: 'init', description: 'Ours', body: 'x', slash: 'init', plugin: 'mine' }
    const harness = [
      { name: 'init', description: 'Write a CLAUDE.md' },
      { name: 'code-review', description: 'Review the code', argumentHint: '[files]' },
    ]
    const items = slashItems('codereview', { commands: [plugin], harness })
    // Yours or the folder's first, with the built-in of its name below it.
    expect(items.map((i) => [i.kind, i.name])).toEqual([
      ['harness', 'code-review'],
      ['builtin', 'code-review'],
    ])
    const init = slashItems('init', { commands: [plugin], harness })
    expect(init[0]!.kind).toBe('command')
    expect(init.some((i) => i.kind === 'harness')).toBe(false)
  })

  it('offers the review commands in a project, and /init only where an agent works in it', () => {
    const offered = (ctx: typeof BASE_CONTEXT) =>
      ['code-review', 'security-review', 'init'].filter((name) => !slashUnavailable(slashBuiltin(name)!, ctx))
    expect(offered(BASE_CONTEXT)).toEqual([])
    expect(offered({ ...BASE_CONTEXT, folder: '/dev/app' })).toEqual(['code-review', 'security-review'])
    expect(offered({ ...BASE_CONTEXT, folder: '/dev/app', harness: 'codex' })).toEqual([
      'code-review',
      'security-review',
      'init',
    ])
    // Claude Code's own are one row each: ours, which sends it as typed for Claude Code to run.
    const harness = [{ name: 'code-review', description: 'Claude Code’s', builtin: true as const }]
    const ctx = { ...BASE_CONTEXT, folder: '/dev/app', harness: 'claude-code' as const }
    expect(slashItems('code-review', { harness, ctx }).filter((i) => i.name === 'code-review')).toHaveLength(1)
    expect(slashItems('review', { ctx })[0]!.name).toBe('code-review')
  })

  it('leaves out its own with a built-in’s name or alias: the built-in runs it', () => {
    const harness = [
      { name: 'compact', description: 'Claude Code’s', builtin: true as const },
      { name: 'cost', description: 'Claude Code’s', builtin: true as const },
    ]
    expect(slashItems('compact', { harness }).map((i) => i.kind)).toEqual(['builtin'])
    expect(slashItems('cost', { harness }).map((i) => [i.kind, i.name])[0]).toEqual(['builtin', 'usage'])
    expect(slashItems('cost', { harness }).some((i) => i.kind === 'harness')).toBe(false)
    expect(typedGoesElsewhere('compact', { harness })).toBe(false)
  })

  it('keeps yours or the folder’s, above the built-in, and typed it goes to Claude Code', () => {
    const harness = [
      { name: 'plan', description: 'Write a plan to PLAN.md' },
      { name: 'status', description: 'What’s deployed' },
    ]
    expect(slashItems('plan', { harness }).map((i) => i.kind)).toEqual(['harness', 'builtin'])
    expect(slashItems('status', { harness })[0]!.kind).toBe('harness')
    expect(typedGoesElsewhere('plan', { harness })).toBe(true)
    expect(typedGoesElsewhere('status', { harness })).toBe(true)
    expect(typedGoesElsewhere('fork', { harness })).toBe(false)
  })

  it('lists skills last, above a command only when they match better', () => {
    const skill = { id: 'pockagent:tidy', name: 'tidy', description: 'Tidy up' }
    const harness = [{ name: 'tidy-up', description: 'Claude Code’s', argumentHint: '' }]
    expect(
      slashItems('', { prompts: [prompt('Tidy notes')], skills: [skill], harness })
        .slice(SLASH_BUILTINS.length)
        .map((i) => i.kind),
    ).toEqual(['prompt', 'harness', 'skill'])
    // A tie goes to the command; one that matches worse goes below, and one typed in full first.
    expect(names(slashItems('tid', { skills: [skill], harness }))).toEqual(['tidy-up', 'tidy'])
    expect(names(slashItems('tidy', { skills: [skill], harness }))).toEqual(['tidy', 'tidy-up'])
    const worse = [{ name: 'notes-tidy', description: '', argumentHint: '' }]
    expect(names(slashItems('tidy', { skills: [skill], harness: worse }))).toEqual(['tidy', 'notes-tidy'])
  })

  it('leaves out the skills and plugin commands Claude Code lists, which are there as pockagent’s', () => {
    const skill = { id: 'claude-code:tidy', name: 'tidy', description: 'Tidy up' }
    const plugin = { name: 'ship', description: 'Ship it', body: 'x', slash: 'ship', plugin: 'release' }
    const harness = [
      { name: 'tidy', description: 'Tidy up' },
      { name: 'release:ship', description: 'Ship it' },
      { name: 'init', description: 'Write a CLAUDE.md' },
    ]
    expect(
      slashItems('', { skills: [skill], commands: [plugin], harness }).flatMap((i) =>
        i.kind === 'harness' ? [i.name] : [],
      ),
    ).toEqual(['init'])
  })
})
