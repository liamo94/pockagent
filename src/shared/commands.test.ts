import { describe, expect, it } from 'vitest'
import {
  COMMANDS,
  bookmarkedChatsOf,
  commandApplies,
  commandNames,
  findCommand,
  listedChats,
  nextHarnessMode,
  paletteCommands,
  starredModel,
  suggestedCommands,
  type CommandContext,
  type CommandDefinition,
} from './commands'
import { typedArgument } from './command-args'
import { BASE_CONTEXT } from './commands.fixture'
import type { Chat, Message, ModelInfo, ProviderInfo } from './types'

const chat = { id: 'c1', title: 'Chat', archivedAt: null, pinned: null, tags: [] as string[] } as Chat
const message = (role: Message['role']): Message =>
  ({ id: role, role, parts: [{ type: 'text', text: 'hi' }], status: 'complete' }) as Message

const base = BASE_CONTEXT

const shown = (ctx: CommandContext): string[] => paletteCommands(ctx, '').map((c) => c.label)

describe('the mode commands and Next mode (⌥⇧⇥)', () => {
  const why = (id: string, ctx: CommandContext): string | null =>
    commandApplies(findCommand(id)!, ctx) ? null : (findCommand(id)!.why?.(ctx) ?? 'no')

  it('change the mode chip’s mode, while it shows', () => {
    expect(why('mode-plan', base)).toBe('needs Claude Code or Codex in a project')
    const project = { ...base, harnessModes: ['ask', 'edits', 'plan', 'full'], harnessMode: 'ask' } as CommandContext
    expect(why('mode-plan', project)).toBeNull()
    expect(why('mode-ask', project)).toBe('already in that mode')
    // A Claude Code chat with no project has only Ask and Full access.
    expect(why('mode-plan', { ...project, harnessModes: ['ask', 'full'] })).toBe('needs a project')
  })

  it('go round to the first mode after the last', () => {
    const ctx = { ...base, harnessModes: ['ask', 'edits', 'plan', 'full'], harnessMode: 'plan' } as CommandContext
    expect(nextHarnessMode(ctx)).toBe('full')
    expect(nextHarnessMode({ ...ctx, harnessMode: 'full' })).toBe('ask')
    expect(nextHarnessMode(base)).toBeNull()
    expect(findCommand('next-mode')!.label!(ctx)).toBe('Next mode: Full access')
  })

  it('review or undo the newest changes only once the reply has finished', () => {
    expect(why('undo-changes', base)).toBe('no changes in this chat yet')
    expect(why('review-changes', { ...base, latestChanges: 'm1', busy: true })).toBe('wait for the reply to finish')
    expect(why('review-changes', { ...base, latestChanges: 'm1' })).toBeNull()
  })
})

describe('COMMANDS', () => {
  it('have unique IDs', () => {
    expect(new Set(COMMANDS.map((c) => c.id)).size).toBe(COMMANDS.length)
  })

  it('give each alias to one command, and none that its own name already has', () => {
    const owners = new Map<string, string>()
    for (const c of COMMANDS as readonly CommandDefinition[]) {
      for (const alias of c.aliases ?? []) {
        expect(owners.get(alias), `"${alias}" is an alias of ${owners.get(alias)} and ${c.id}`).toBeUndefined()
        expect(c.title.toLowerCase()).not.toContain(alias)
        owners.set(alias, c.id)
      }
    }
  })

  it('only offer what applies to a new chat', () => {
    expect(shown(base)).toEqual([
      'New chat',
      'New temporary chat',
      'Open chat…',
      'Expand window',
      'Make window bigger',
      'Make window smaller',
      'Window size…',
      'Move window…',
      'Move window left',
      'Move window right',
      'Move window up',
      'Move window down',
      'Snap window left',
      'Snap window right',
      'Snap window up',
      'Snap window down',
      'Window opens: At the cursor',
      // The small window's chat list, as a modal (Liam).
      'Show sidebar',
      'Hide window',
      'Settings…',
      'Keyboard shortcuts…',
      'Show welcome',
      'Recovery code…',
      'New recovery code…',
      'Turn local only on',
      'Appearance: System',
      'Bigger text',
      'Smaller text',
      'Message font: System',
      'Density: Comfortable',
      'Theme: pockagent',
      'Open data folder',
      'Copy diagnostics',
      'Report a problem',
      'Open inspector',
      'Turn request recording on',
      'Usage',
      'Bookmarks…',
      'Saved…',
      'Export everything…',
      'Import a pockagent export…',
      'Costliest chats…',
      'Tool log',
      'Copy last request',
      'Speak a message',
      'Search chats',
      'Go to message box',
      'System prompt…',
      'Remember…',
      'Do in the background…',
      'Tools in this chat…',
      'Tools for this model…',
      'Attach clipboard',
      'Attach file…',
      'Attach screenshot',
      'Attach page…',
      'Attach folder…',
      'Link a chat…',
      'Link code…',
      'Link project…',
      'Reply shape…',
    ])
  })

  it('offer saved prompts once there are some', () => {
    expect(shown(base)).not.toContain('Run saved prompt…')
    expect(shown({ ...base, savedPrompts: 2 })).toContain('Run saved prompt…')
  })

  it('offer chat commands once the chat has messages', () => {
    const ctx: CommandContext = {
      ...base,
      chat,
      messages: [message('user'), message('assistant'), message('user'), message('assistant')],
      lastReply: 'hi',
      providerName: 'Anthropic',
      modelName: 'Claude Opus 5.5',
      expanded: true,
      sidebarHidden: false,
    }
    expect(shown(ctx)).toEqual([
      'Provider: Anthropic',
      'Model: Claude Opus 5.5',
      'Side by side with…',
      'New chat',
      'New temporary chat',
      'Open chat…',
      'Collapse window',
      'Make window bigger',
      'Make window smaller',
      'Window size…',
      'Move window…',
      'Move window left',
      'Move window right',
      'Move window up',
      'Move window down',
      'Snap window left',
      'Snap window right',
      'Snap window up',
      'Snap window down',
      'Window opens: At the cursor',
      'Hide sidebar',
      'Hide window',
      'Settings…',
      'Keyboard shortcuts…',
      'Show welcome',
      'Recovery code…',
      'New recovery code…',
      'Turn local only on',
      'Appearance: System',
      'Bigger text',
      'Smaller text',
      'Message font: System',
      'Density: Comfortable',
      'Theme: pockagent',
      'Open data folder',
      'Copy diagnostics',
      'Report a problem',
      'Open inspector',
      'Turn request recording on',
      'Usage',
      'Bookmarks…',
      'Saved…',
      'Export everything…',
      'Import a pockagent export…',
      'Costliest chats…',
      'Tool log',
      'Copy last request',
      'Paste last reply into previous app',
      'Paste last reply as Markdown',
      'Paste last reply as plain text',
      'Copy last reply',
      'Speak a message',
      'Read last reply aloud',
      'Copy last reply as Markdown',
      'Copy last reply as plain text',
      'Copy link to chat',
      'Copy chat as Markdown',
      'Export…',
      'Open chat in editor',
      'Regenerate reply',
      'Rerun with model…',
      'Edit last message',
      'Jump to latest message',
      'Find in chat…',
      'Search chats',
      'Go to message box',
      'Chat info…',
      'System prompt…',
      'Remember…',
      'Do in the background…',
      'Tools in this chat…',
      'Tools for this model…',
      'Leave memory out of this chat',
      'Fork from here',
      'Move to a new chat',
      'Pin a note…',
      'Attach clipboard',
      'Attach file…',
      'Attach screenshot',
      'Attach page…',
      'Attach folder…',
      'Link a chat…',
      'New chat linked to this one',
      'Link code…',
      'Link project…',
      'Continue on…',
      'Reply shape…',
      'Rename chat…',
      'Mark chat done',
      'Snooze chat…',
      'Bookmark chat',
      'Tag chat…',
      'Delete chat',
      'Copy summary of chat',
      'Compact chat',
      'Start over in a new chat',
    ])
  })

  it('offer Keep, and not Archive, in a temporary chat', () => {
    const ctx: CommandContext = { ...base, chat: { ...chat, temporary: true }, messages: [message('user')] }
    expect(shown(ctx)).toContain('Keep this chat')
    expect(shown(ctx)).not.toContain('Mark chat done')
    expect(shown({ ...ctx, chat })).not.toContain('Keep this chat')
    // Its summary would be saved in the new chat.
    expect(shown(ctx)).not.toContain('New chat linked to this one')
    expect(shown({ ...ctx, chat })).toContain('New chat linked to this one')
  })

  it('leave temporary chats out of the list', () => {
    expect(
      listedChats({
        ...base,
        chats: [
          { ...chat, temporary: true },
          { ...chat, id: 'c2' },
        ],
      }),
    ).toEqual([{ ...chat, id: 'c2' }])
  })

  it('swap Compact for Stop while a reply runs, and Mark done for Mark not done', () => {
    const ctx: CommandContext = {
      ...base,
      chat: { ...chat, archivedAt: 1 },
      messages: [message('user'), message('assistant'), message('user')],
      busy: true,
    }
    const titles = shown(ctx)
    expect(titles).toContain('Stop reply')
    expect(titles).toContain('Mark chat not done')
    expect(titles).not.toContain('Compact chat')
    expect(titles).not.toContain('Mark chat done')
    // Nothing to rerun or edit while it's busy.
    expect(titles).not.toContain('Regenerate reply')
    expect(titles).not.toContain('Edit last message')
    // Or half of it would be pasted.
    expect(shown({ ...ctx, lastReply: 'Half a' })).not.toContain('Paste last reply into previous app')
    expect(shown({ ...ctx, lastReply: 'Half a' })).not.toContain('Paste last reply as plain text')
    expect(shown({ ...ctx, lastReply: 'Half a' })).toContain('Copy last reply')
  })

  it('offer Continue for a cut-off reply, Retry for a failed one, and code when there is some', () => {
    const cutOff = { ...message('assistant'), finishReason: 'length' } as Message
    const failed = { ...message('assistant'), status: 'error' } as Message
    const withCode = { ...base, chat, lastReply: 'Here:\n\n```sh\nls\n```' }
    expect(shown({ ...withCode, messages: [message('user'), cutOff] })).toEqual(
      expect.arrayContaining(['Continue reply', 'Regenerate reply', 'Copy last code block', 'Paste last code block']),
    )
    expect(shown({ ...withCode, busy: true })).not.toContain('Paste last code block')
    expect(shown({ ...base, chat, messages: [message('user'), failed] })).toContain('Retry reply')
  })

  it('help you get around other chats', () => {
    const titles = shown({ ...base, nextUnreadChatId: 'c2', runningChats: 2, deletedChat: { ...chat, title: 'Old' } })
    expect(titles).toEqual(expect.arrayContaining(['Next unread chat', 'Running chats (2)…', 'Reopen “Old”']))
  })

  it('switch chats only when there is somewhere to go', () => {
    const applies = (id: string, ctx: CommandContext): boolean => commandApplies(findCommand(id)!, ctx)
    const two = [chat, { ...chat, id: 'c2' }]
    expect(applies('cycle-chats', { ...base, chat, chats: [chat] })).toBe(false)
    expect(applies('cycle-chats', { ...base, chat, chats: two })).toBe(true)
    expect(applies('cycle-chats-back', { ...base, chats: [chat] })).toBe(true)
    // ⌘1 to ⌘9 open bookmarked chats only, so a key always means the same chat.
    expect(applies('go-to-chat-1', { ...base, chats: two })).toBe(false)
    const marked = two.map((c, i) => ({ ...c, pinned: i }))
    expect(applies('go-to-chat-2', { ...base, chats: marked })).toBe(true)
    expect(applies('go-to-chat-3', { ...base, chats: marked })).toBe(false)
    expect(applies('go-to-chat-2', { ...base, chats: [marked[0]!, { ...marked[1]!, archivedAt: 1 }] })).toBe(false)
  })

  it('switch to starred models from any connected provider, listed or not', () => {
    const sonnet = { providerId: 'anthropic', modelId: 'sonnet', name: 'Sonnet' } as ModelInfo
    const unlisted = { providerId: 'anthropic', modelId: 'old', name: 'Old' } as ModelInfo
    const anthropic = { id: 'anthropic', connected: true, models: [sonnet] } as unknown as ProviderInfo
    const ctx = { ...base, providerName: 'Anthropic', providers: [anthropic], models: [sonnet, unlisted] }
    const starred = [sonnet, unlisted, { providerId: 'openai', modelId: 'gpt' }]
    expect(starredModel({ ...ctx, starred }, 1)).toBe(sonnet)
    expect(starredModel({ ...ctx, starred }, 2)).toBe(unlisted)
    // Its key isn't connected: no model, but ⌥⌘3 still applies, to say so and offer Unstar.
    expect(starredModel({ ...ctx, starred }, 3)).toBeNull()
    const applies = (n: number): boolean => commandApplies(findCommand(`starred-model-${n}`)!, { ...ctx, starred })
    expect([1, 2, 3, 4].map(applies)).toEqual([true, true, true, false])
  })

  it('go to bookmarked chats in their order, and list the rest newest first', () => {
    const chats = [chat, { ...chat, id: 'c2' }, { ...chat, id: 'c3', pinned: 4 }, { ...chat, id: 'c4', pinned: 1 }]
    expect(bookmarkedChatsOf({ ...base, chats }).map((c) => c.id)).toEqual(['c4', 'c3'])
    expect(listedChats({ ...base, chats }).map((c) => c.id)).toEqual(['c1', 'c2', 'c3', 'c4'])
    // A done chat keeps its bookmark, but isn't in either list.
    const archived = { ...chat, id: 'c5', pinned: 0, archivedAt: 1 }
    expect(bookmarkedChatsOf({ ...base, chats: [...chats, archived] }).map((c) => c.id)).toEqual(['c4', 'c3'])
  })

  it('bookmark a saved chat in the list, and take a bookmark off even once done', () => {
    const titles = (c: Chat): string[] =>
      shown({ ...base, chat: c }).filter((t) => /chat’?s? bookmark|bookmark chat/i.test(t))
    expect(titles(chat)).toEqual(['Bookmark chat'])
    expect(titles({ ...chat, pinned: 0 })).toEqual(['Remove chat’s bookmark'])
    expect(titles({ ...chat, archivedAt: 1 })).toEqual([])
    expect(titles({ ...chat, archivedAt: 1, pinned: 0 })).toEqual(['Remove chat’s bookmark'])
    expect(titles({ ...chat, temporary: true })).toEqual([])
  })

  it('find Start over first by its aliases and its name (review of #638)', () => {
    const ctx = { ...base, chat, messages: [{ id: 'm1' }] as Message[], textSize: 110 }
    for (const query of ['reset', 'start over', 'clear context'])
      expect(paletteCommands(ctx, query)[0]?.id, query).toBe('start-over')
    expect(paletteCommands(ctx, 'fresh')[0]?.id).toBe('new-chat')
  })

  it('count aliases as names, so "pin chat" bookmarks the chat rather than pinning a note', () => {
    const names = commandNames({ ...base, chat })
    expect(names).toContain('pin chat')
    expect(typedArgument('pin chat', names)).toBeNull()
    expect(typedArgument('pin Postgres 16', names)).toEqual({ id: 'pin-note', text: 'Postgres 16' })
  })

  it('tag a saved chat, saying the tags it has (11.2)', () => {
    const titles = (c: Chat): string[] => shown({ ...base, chat: c }).filter((t) => /^tag/i.test(t))
    expect(titles(chat)).toEqual(['Tag chat…'])
    expect(titles({ ...chat, tags: ['tax', 'receipts'] })).toEqual(['Tags: #tax #receipts'])
    expect(titles({ ...chat, temporary: true })).toEqual([])
  })

  it('go back to the chat from a view over it, and close Settings with its own keys', () => {
    expect(shown(base)).not.toContain('Back to chat')
    expect(shown({ ...base, view: 'usage' })).toEqual(expect.arrayContaining(['Back to chat', 'Settings…']))
    expect(shown({ ...base, view: 'settings' })).toEqual(expect.arrayContaining(['Back to chat', 'Close Settings']))
    // From the chat, Back and Forward go through the chats you've opened (11.9).
    const went = shown({ ...base, backTo: 'Plans', forwardTo: 'Tax' })
    expect(went).toEqual(expect.arrayContaining(['Back to “Plans”', 'Forward to “Tax”']))
    expect(shown({ ...base, view: 'usage', forwardTo: 'Tax' })).not.toContain('Forward to “Tax”')
  })

  it('name the editor a chat opens in', () => {
    expect(shown({ ...base, chat, messages: [message('user')], editor: 'zed' })).toContain('Open chat in Zed')
  })

  it('offer what the chat’s own buttons do', () => {
    const applies = (id: string, ctx: CommandContext): boolean => commandApplies(findCommand(id)!, ctx)
    expect(applies('stop-side-by-side', base)).toBe(false)
    expect(applies('stop-side-by-side', { ...base, alongside: true })).toBe(true)
    expect(applies('edit-queued-message', { ...base, queued: true })).toBe(true)
    expect(shown({ ...base, recording: true })).toContain('Turn request recording off')
  })

  it('apply the commands ⌘K leaves out only when they can act', () => {
    const applies = (id: string, ctx: CommandContext): boolean => commandApplies(findCommand(id)!, ctx)
    const withMessages = { ...base, chat, messages: [message('user')] }
    expect(applies('select-previous-message', base)).toBe(false)
    expect(applies('select-previous-message', withMessages)).toBe(true)
    expect(applies('select-next-message', withMessages)).toBe(false)
    expect(applies('select-next-message', { ...withMessages, messageSelected: true })).toBe(true)
    // The small window shows the chat list as a modal (Liam), so ⌘\ works in both.
    expect(applies('toggle-sidebar', base)).toBe(true)
    expect(findCommand('toggle-sidebar')!.label!({ ...base, sidebarHidden: false })).toBe('Hide sidebar')
    // Pinning only matters when clicking away would send it behind or hide it, or to unpin.
    expect(applies('toggle-pinned', base)).toBe(false)
    expect(applies('toggle-pinned', { ...base, clickAway: 'behind' })).toBe(true)
    expect(applies('toggle-pinned', { ...base, clickAway: 'hide' })).toBe(true)
    expect(applies('toggle-pinned', { ...base, pinned: true })).toBe(true)
    expect(applies('paste-last-reply', withMessages)).toBe(false)
    expect(applies('copy-last-reply', { ...withMessages, lastReply: 'hi' })).toBe(true)
  })
})

describe('paletteCommands', () => {
  // Picked in this order: the first most lately.
  const labels = (recent: string[], query: string): string[] =>
    paletteCommands(base, query, (key) => {
      const at = recent.indexOf(key.replace('command:', ''))
      return at === -1 ? 0 : 1 - at / 10
    }).map((c) => c.label)

  it('lists what you picked recently first before you type', () => {
    expect(labels(['copy-diagnostics', 'open-settings'], '').slice(0, 3)).toEqual([
      'Copy diagnostics',
      'Settings…',
      'New chat',
    ])
  })

  it('puts the best match first once you type, with recent first among equals', () => {
    expect(labels([], 'open')[0]).toBe('Open chat…')
    expect(labels(['open-data-folder'], 'open')[0]).toBe('Open data folder')
    expect(labels(['open-data-folder'], 'chat open')[0]).toBe('Open chat…')
  })

  const reasons = (ctx: CommandContext, query: string): string[] =>
    paletteCommands(ctx, query).flatMap((c) => (c.reason ? [`${c.label} · ${c.reason}`] : []))

  it('finds a command by an alias, and forgives a typo', () => {
    expect(labels([], 'dark')).toEqual(['Appearance: System'])
    expect(labels([], 'preferences')[0]).toBe('Settings…')
    expect(labels([], 'setings')[0]).toBe('Settings…')
    expect(labels([], 'nwc')[0]).toBe('New chat')
  })

  it('lists the chats that link here only when there are some', () => {
    const ids = (ctx: CommandContext): string[] => paletteCommands(ctx, 'link').map((c) => c.id)
    expect(ids(base)).not.toContain('linked-from')
    expect(paletteCommands({ ...base, linkedFrom: 2 }, 'link here')[0]?.label).toBe('Chats that link here (2)…')
  })

  it('opens the chat this one came from while it’s there, and says why not once it’s gone', () => {
    const from = { ...chat, id: 'from', title: 'Trip planning' }
    const started = { ...chat, id: 'started', startedFrom: 'from' }
    const ids = (ctx: CommandContext): string[] => paletteCommands(ctx, 'came from').map((c) => c.id)
    expect(ids({ ...base, chat })).not.toContain('open-started-from')
    expect(paletteCommands({ ...base, chat: started, chats: [from, started] }, 'parent chat')[0]?.label).toBe(
      'Open the chat it came from, “Trip planning”',
    )
    expect(reasons({ ...base, chat: started, chats: [started] }, 'came from')).toContain(
      'Open the chat it came from · that chat is gone',
    )
  })

  it('links a project, and names the one linked', () => {
    expect(labels([], 'cwd')[0]).toBe('Link project…')
    const ctx = { ...base, folder: '/Users/me/dev/pockagent' }
    // Every linked folder is a project; "folder" still finds them.
    expect(paletteCommands(ctx, 'folder').map((c) => c.label)).toEqual(
      expect.arrayContaining(['Project: pockagent', 'Unlink project']),
    )
    expect(paletteCommands({ ...base, view: 'settings' }, 'link folder').map((c) => c.id)).not.toContain('link-folder')
  })

  it('offers what to do with the linked folder', () => {
    const folder = '/Users/me/dev/pockagent'
    const labelsFor = (ctx: CommandContext) => paletteCommands(ctx, '').map((c) => c.label)
    expect(labelsFor({ ...base, folder, chat })).toEqual(
      expect.arrayContaining(['Open pockagent in…', 'Copy project path', 'New chat in pockagent']),
    )
    // A project's name, when the folder is the project's own.
    const project = { id: 'p1', name: 'Pocket', folder }
    expect(labelsFor({ ...base, folder, chat, project })).toContain('New chat in Pocket')
    // A new chat already in it has nothing new to start.
    expect(labelsFor({ ...base, folder })).not.toContain('New chat in pockagent')
    expect(paletteCommands(base, 'copy folder path')[0]).toMatchObject({ reason: 'link a project first' })
    // Linking one to a new chat wouldn't help, so a new chat isn't told to.
    expect(paletteCommands(base, 'new chat in folder').find((c) => c.id === 'new-chat-in-folder')).toBeUndefined()
    expect(
      paletteCommands({ ...base, chat }, 'new chat in folder').find((c) => c.id === 'new-chat-in-folder'),
    ).toMatchObject({ label: 'New chat in this project', reason: 'link a project first' })
  })

  it('opens any linked folder’s project settings, and makes a folder inside a project its own', () => {
    const folder = '/Users/me/dev/pockagent'
    const labelsFor = (ctx: CommandContext) => paletteCommands(ctx, '').map((c) => c.label)
    // No settings yet: named after the folder, made when opened.
    expect(labelsFor({ ...base, folder, chat })).toContain('Project settings: pockagent')
    expect(labelsFor({ ...base, folder, chat })).not.toContain('Make pockagent its own project…')
    const project = { id: 'p1', name: 'Pocket', folder }
    expect(labelsFor({ ...base, folder, chat, project })).toContain('Project settings: Pocket')
    // A folder inside it is in it, unless made its own.
    const inside = `${folder}/site`
    expect(labelsFor({ ...base, folder: inside, chat, project })).toEqual(
      expect.arrayContaining(['Project settings: Pocket', 'Make site its own project…']),
    )
    expect(paletteCommands(base, 'project settings')[0]).toMatchObject({ reason: 'link a project first' })
  })

  it('finds a command by its name when its label says something else', () => {
    const ctx = { ...base, providerName: 'Anthropic', modelName: 'Claude Opus' }
    expect(paletteCommands(ctx, 'choose provider')[0]?.label).toBe('Provider: Anthropic')
  })

  it('says why a command you searched for doesn’t apply, after the ones that do', () => {
    const chat = { id: 'c1', title: 'Chat', archivedAt: null, tags: [] as string[] } as Chat
    const ctx = { ...base, chat, messages: [message('user')] }
    expect(reasons(ctx, '')).toEqual([])
    expect(reasons(ctx, 'compact')).toEqual(['Compact chat · needs a longer chat'])
    expect(reasons({ ...ctx, busy: true }, 'paste last')).toContain(
      'Paste last reply into previous app · wait for the reply to finish',
    )
    // By its title: the label names the branch it would go to.
    expect(reasons(ctx, 'next branch')).toEqual(['Next branch · no other versions here'])
    const shown = paletteCommands(ctx, 'copy')
    expect(shown.findIndex((c) => c.reason)).toBeGreaterThan(shown.findIndex((c) => c.id === 'copy-chat-markdown'))
  })

  it('gives reasons only for a search that starts its words, not for a letter inside them', () => {
    const ctx = { ...base, chat, messages: [message('user')] }
    expect(reasons(ctx, 'e')).toEqual([])
    // Copy's reasons, but not Compact chat's: c-o-p is only letters picked out of it.
    expect(reasons(ctx, 'cop').every((reason) => reason.startsWith('Copy'))).toBe(true)
    expect(reasons(ctx, 'compcat')).toEqual(['Compact chat · needs a longer chat'])
  })

  it('gives no reasons while Settings covers the chat', () => {
    expect(reasons({ ...base, view: 'settings' }, 'compact')).toEqual([])
  })
})

describe('suggestedCommands', () => {
  const chat = { id: 'c1', title: 'Chat', archivedAt: null, tags: [] as string[] } as Chat
  const reply = (status: Message['status'], finishReason?: string): Message =>
    ({ id: 'r', role: 'assistant', parts: [{ type: 'text', text: 'hi' }], status, finishReason }) as Message
  const withReply = (m: Message): CommandContext => ({ ...base, chat, messages: [message('user'), m], lastReply: 'hi' })

  it('suggests nothing when nothing fits', () => {
    expect(suggestedCommands(base)).toEqual([])
    expect(suggestedCommands(withReply(reply('complete')))).toEqual([])
  })

  it('suggests Stop while a reply runs, Retry after an error and Continue after a cut-off', () => {
    expect(suggestedCommands({ ...withReply(reply('streaming')), busy: true })).toEqual(['stop-reply'])
    expect(suggestedCommands(withReply(reply('error')))).toEqual(['regenerate-reply'])
    expect(suggestedCommands(withReply(reply('complete', 'length')))).toEqual(['continue-reply'])
  })

  it('suggests pasting a reply that replaces your selection, and the selected message’s actions, three at most', () => {
    expect(suggestedCommands({ ...withReply(reply('complete')), replacing: true })).toEqual(['paste-last-reply'])
    const selected = { ...withReply(reply('complete')), messageSelected: true, replacing: true }
    expect(suggestedCommands(selected)).toEqual(['paste-last-reply', 'message-actions', 'rerun-with-model'])
  })
})
