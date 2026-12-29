import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { updatedText, updateSaid, type ConflictReport, type UpdateDone, type UpdateResult } from '@shared/git'
import { byPockagent, textParts } from '@shared/message-parts'
import type { AppEvent, AttachmentInput, Chat, Message } from '@shared/types'
import type { Rebasing } from '../settings/app-state'
import { ConflictFixer, type FixerDeps } from './conflict-fixer'
import { stoppedAt } from './rebase-conflicts'
import { updateBranch } from './update-branch'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const temp = (name: string): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), `fixer-${name}-`)))
  made.push(dir)
  return dir
}
const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()

function clone(origin: string): string {
  const dir = temp('clone')
  git(dir, 'clone', '-q', origin, '.')
  for (const [key, value] of [
    ['user.email', 't@example.com'],
    ['user.name', 'T'],
    ['gc.auto', '0'],
    ['rerere.enabled', 'false'],
  ])
    git(dir, 'config', key!, value!)
  return dir
}

function commit(dir: string, file: string, text: string, message = `Change ${file}`): void {
  writeFileSync(join(dir, file), text)
  git(dir, 'add', '-A')
  git(dir, 'commit', '-qm', message)
}

/** A pushed `feature` whose one commit conflicts with what someone else pushed to main since. */
function conflicting(): string {
  const origin = temp('origin')
  git(origin, 'init', '-q', '--bare', '-b', 'main')
  const dir = clone(origin)
  git(dir, 'switch', '-qc', 'main')
  commit(dir, 'a.txt', 'one\n', 'First')
  git(dir, 'push', '-q', '-u', 'origin', 'main')
  git(dir, 'remote', 'set-head', 'origin', 'main')
  git(dir, 'switch', '-qc', 'feature')
  commit(dir, 'a.txt', 'feature\n', 'Feature’s a')
  git(dir, 'push', '-q', '-u', 'origin', 'feature')
  const other = clone(origin)
  commit(other, 'a.txt', 'main\n', 'Main’s a')
  git(other, 'push', '-q', 'origin', 'main')
  return dir
}

const chatIn = (path: string, over: Partial<Chat> = {}): Chat =>
  ({
    id: 'c1',
    title: 'Fix the login',
    folder: '/dev/app',
    worksInFolder: true,
    model: { providerId: 'claude-code', modelId: 'sonnet' },
    worktree: { path, top: path, branch: 'feature', repo: '/dev/app' },
    ...over,
  }) as Chat

/**
 * A chat service standing in for ChatService: each message pockagent sends is saved, and its
 * "reply" runs `reply` (the agent editing files) and ends as it says.
 */
function setup(
  chats: Chat[],
  reply: (text: string) => { status?: 'complete' | 'stopped' | 'error'; say?: string } | 'hang',
) {
  const messages: Message[] = []
  const events: AppEvent[] = []
  const sent: { text: string; attachments: AttachmentInput[]; pass: string }[] = []
  let rebasing: Rebasing[] = []
  let passes = 0
  const stopped: string[] = []
  let hanging: (() => void) | null = null
  const deps: FixerDeps = {
    store: {
      listChats: async () => chats,
      getChat: async (id) => chats.find((c) => c.id === id) ?? null,
      listMessages: async () => messages,
      updateMessage: async (id, patch) => {
        const i = messages.findIndex((m) => m.id === id)
        messages[i] = { ...messages[i]!, ...patch } as Message
        return messages[i]!
      },
    },
    send: async (chatId, text, attachments, { pass, by, whenEnded }) => {
      sent.push({ text, attachments, pass })
      const asked = { id: `m${messages.length}`, chatId, role: 'user', parts: textParts(text, by) } as Message
      messages.push(asked)
      const answer = reply(text)
      const end = (status: 'complete' | 'stopped' | 'error', say = ''): void => {
        const message = {
          id: `m${messages.length}`,
          chatId,
          role: 'assistant',
          parentId: asked.id,
          parts: textParts(say),
          usage: { inputTokens: 1000, outputTokens: 100, price: { input: 3, output: 15 } },
          error: null,
        } as unknown as Message
        messages.push(message)
        whenEnded({ status, message })
      }
      if (answer === 'hang') hanging = () => end('stopped')
      else setTimeout(() => end(answer.status ?? 'complete', answer.say), 1)
    },
    stop: (chatId) => {
      stopped.push(chatId)
      hanging?.()
    },
    pass: () => `pass-${++passes}`,
    emit: (event) => events.push(event),
    state: { rebasing: () => rebasing, setRebasing: (list) => void (rebasing = list) },
  }
  return { deps, messages, events, sent, stopped, rebasing: () => rebasing }
}

const reportOf = (messages: Message[]): ConflictReport | undefined =>
  messages.flatMap((m) => m.parts).flatMap((p) => (p.type === 'text' && p.report ? [p.report] : []))[0]

describe('ConflictFixer (15.9)', () => {
  it('finds the chat whose own made worktree the folder is, Claude Code or Codex, and not when it signs', async () => {
    const dir = conflicting()
    const own = chatIn(dir)
    const { deps } = setup(
      [
        chatIn(dir, { id: 'plain', worktree: null }),
        chatIn(dir, { id: 'keys', model: { providerId: 'anthropic', modelId: 'claude' } }),
        chatIn(dir, { id: 'new', worktree: 'new', folder: dir }),
        own,
      ],
      () => ({}),
    )
    expect((await new ConflictFixer(deps).chatFor(dir))?.id).toBe('c1')
    expect(await new ConflictFixer(deps).chatFor(join(dir, 'elsewhere'))).toBeNull()
    expect(await new ConflictFixer({ ...deps, signs: async () => true }).chatFor(dir)).toBeNull()
  })

  it('asks the chat to fix them as pockagent, the story once as a page, and reports with the cost', async () => {
    const dir = conflicting()
    const chat = chatIn(dir)
    // While it works, a quit would leave this rebase for the next launch to put back.
    let marked: Rebasing[] = []
    const { deps, messages, sent, rebasing } = setup([chat], () => {
      marked = rebasing()
      writeFileSync(join(dir, 'a.txt'), 'main and feature\n')
      return { say: 'Kept both lines.' }
    })
    const fixer = new ConflictFixer(deps)
    const fix = fixer.fixWith(chat, { folder: dir, branch: 'feature', about: 'Says feature.' })
    const result = await updateBranch(dir, null, { fix })
    expect(result).toMatchObject({ state: 'updated' })
    expect(marked).toMatchObject([{ top: dir, chatId: 'c1' }])
    expect(rebasing()).toEqual([])
    expect(sent).toHaveLength(1)
    expect(sent[0]!.text).toContain('`a.txt`: changed on both sides')
    expect(sent[0]!.pass).toBe('pass-1')
    expect(sent[0]!.attachments[0]).toMatchObject({ kind: 'page', name: 'What changed on main' })
    expect(new TextDecoder().decode(sent[0]!.attachments[0]!.data)).toContain('Says feature.')
    expect(byPockagent(messages[0])).toBe(true)
    const said = updatedText((result as { done: UpdateDone }).done)
    expect(said).toBe('Fixed conflicts in a.txt and moved feature’s commit onto main’s latest and pushed it.')
    await fixer.report(dir, result, said)
    expect(reportOf(messages)).toEqual({
      outcome: 'fixed',
      branch: 'feature',
      base: 'main',
      files: ['a.txt'],
      rounds: 1,
      said,
      cost: (1000 * 3 + 100 * 15) / 1_000_000,
    })
    expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('main and feature\n')
  })

  it('updates with the chat’s fix, asking about the pull request only then, and reports a push put back as stopped (15.9b)', async () => {
    const dir = conflicting()
    const about = vi.fn(async () => 'Says feature.')
    const { deps: none } = setup([], () => ({}))
    const plain = vi.fn(
      async (fix?: unknown) => ({ state: 'current', branch: 'feature', base: 'main', fix }) as UpdateResult,
    )
    await new ConflictFixer(none).updating(dir, { branch: 'feature', about, said: updateSaid }, plain)
    expect(plain).toHaveBeenCalledTimes(1)
    expect(plain.mock.calls[0]![0]).toBeUndefined()
    expect(about).not.toHaveBeenCalled()

    const { deps, messages } = setup([chatIn(dir)], () => {
      writeFileSync(join(dir, 'a.txt'), 'main and feature\n')
      return { say: 'Kept both lines.' }
    })
    // A waiting merge's update whose push failed puts the branch back: nothing was fixed in the end.
    const result = await new ConflictFixer(deps).updating(
      dir,
      { branch: 'feature', about, said: updateSaid },
      async (fix) => {
        const updated = await updateBranch(dir, null, { ...(fix && { fix }) })
        if (updated.state !== 'updated') return updated
        return { ...updated, done: { ...updated.done, pushed: false, putBack: true, pushError: 'stale info' } }
      },
    )
    expect(about).toHaveBeenCalledTimes(1)
    expect(reportOf(messages)).toMatchObject({
      outcome: 'stopped',
      files: [],
      rounds: 1,
      said: 'Fixed the conflicts, but the push failed (stale info), so feature is back as it was.',
    })
    expect(result).toMatchObject({ state: 'updated' })
  })

  it('stops a round past its time, puts the branch back and says why', async () => {
    const dir = conflicting()
    const before = git(dir, 'rev-parse', 'HEAD')
    const chat = chatIn(dir)
    const { deps, messages, stopped } = setup([chat], () => 'hang')
    const fixer = new ConflictFixer({ ...deps, timeoutMs: 20 })
    const result = await updateBranch(dir, null, {
      fix: fixer.fixWith(chat, { folder: dir, branch: 'feature' }),
    })
    expect(stopped).toEqual(['c1'])
    expect(result).toMatchObject({
      state: 'conflicts',
      stopped: 'The reply took more than 0 minutes, so pockagent stopped it.',
    })
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(before)
    await fixer.report(dir, result, 'Stopped.')
    expect(reportOf(messages)).toMatchObject({ outcome: 'stopped', branch: 'feature', rounds: 1 })
  })

  it('puts back at launch a rebase it was fixing when it quit, and only that one', async () => {
    const dir = conflicting()
    const before = git(dir, 'rev-parse', 'HEAD')
    git(dir, 'fetch', '-q')
    expect(() => git(dir, '-c', 'core.editor=true', 'rebase', 'origin/main')).toThrow()
    const at = (await stoppedAt(dir))!
    const chat = chatIn(dir)
    const { deps, messages, rebasing } = setup([chat], () => ({}))
    messages.push({ id: 'm0', chatId: 'c1', role: 'user', parts: textParts('Fix them', 'pockagent') } as Message)
    deps.state.setRebasing([
      { top: dir, onto: at.onto, origHead: at.origHead, chatId: 'c1' },
      { top: temp('gone'), onto: at.onto, origHead: at.origHead, chatId: 'c1' },
    ])
    await new ConflictFixer(deps).recover()
    expect(await stoppedAt(dir)).toBeNull()
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(before)
    expect(rebasing()).toEqual([])
    expect(reportOf(messages)?.said).toContain('so feature was put back as it was')
    // One you started yourself since isn't pockagent's to abort.
    expect(() => git(dir, '-c', 'core.editor=true', 'rebase', 'origin/main')).toThrow()
    deps.state.setRebasing([{ top: dir, onto: at.onto, origHead: 'someone-else', chatId: 'c1' }])
    await new ConflictFixer(deps).recover()
    expect(await stoppedAt(dir)).not.toBeNull()
  })
})
