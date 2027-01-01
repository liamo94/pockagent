import { describe, expect, it } from 'vitest'
import type { MergeRequest } from './merges'
import { chatsSaid, chatWait, chatWaits, type CarryOn, type WaitedChat } from './waiting'

const merge = (change: Partial<MergeRequest> = {}): MergeRequest => ({
  id: 'm1',
  chatId: 'c1',
  folder: '/repo',
  repo: 'me/repo',
  pr: 606,
  title: 'Waiting state',
  url: 'https://github.com/me/repo/pull/606',
  base: 'main',
  head: 'aaa',
  askedAt: 1000,
  status: 'waiting',
  said: 'Waiting for Checks (Linux).',
  checks: ['Checks (Linux)'],
  ...change,
})

describe('chatWait', () => {
  it('says what a merge waits on, and since when', () => {
    expect(chatWait('c1', [merge()])).toEqual({
      label: 'Waiting on #606’s checks',
      detail: 'Waiting for Checks (Linux).',
      since: 1000,
      needsYou: false,
      merges: ['m1'],
    })
    expect(chatWait('c1', [merge({ status: 'merging' })])?.label).toBe('Merging #606…')
    expect(chatWait('c1', [merge({ status: 'queued' })])?.label).toBe('#606 is in main’s merge queue')
    expect(chatWait('c1', [merge({ place: { position: 2, after: 571 } })])?.label).toBe(
      'Waiting for #571 to merge first',
    )
    expect(chatWait('c1', [merge({ stack: { number: 1, below: [{ pr: 605, head: 'b', title: '' }] } })])?.label).toBe(
      'Waiting on #605 and #606’s checks',
    )
  })

  it('is Needs you when the merge waits on you, not on CI', () => {
    const failed = chatWait('c1', [merge({ you: true, failed: ['Changelog'] })])
    expect(failed).toMatchObject({ label: '#606’s Changelog failed', needsYou: true })
    expect(chatWait('c1', [merge({ you: true, said: 'Waiting for a review.' })])).toMatchObject({
      label: '#606 needs you',
      detail: 'Waiting for a review.',
      needsYou: true,
    })
  })

  it('is nothing once the merge ends, or for another chat', () => {
    expect(chatWait('c1', [merge({ status: 'merged' })])).toBeNull()
    expect(chatWait('c1', [merge({ status: 'cancelled' })])).toBeNull()
    expect(chatWait('c2', [merge()])).toBeNull()
  })

  it('names several, leaving out the layers of a chain asked along with one', () => {
    const merges = [merge(), merge({ id: 'm2', pr: 607, askedAt: 500 }), merge({ id: 'm3', pr: 605, addedFor: 'm1' })]
    expect(chatWait('c1', merges)).toMatchObject({
      label: 'Waiting on #606 and #607',
      since: 500,
      merges: ['m1', 'm2'],
    })
    const stuck = [merge(), merge({ id: 'm2', pr: 607, you: true, said: 'A review asked for changes.' })]
    // Only the one that needs you is named.
    expect(chatWait('c1', stuck)).toMatchObject({
      label: '#607 needs you',
      detail: 'A review asked for changes.',
      needsYou: true,
    })
    const both = [merge({ you: true }), merge({ id: 'm2', pr: 607, you: true }), merge({ id: 'm3', pr: 608 })]
    expect(chatWait('c1', both)?.label).toBe('#606 and #607 need you')
  })

  it('shows a chain by what holds it up', () => {
    const top = merge({ after: 605 })
    const layer = merge({ id: 'm3', pr: 605, addedFor: 'm1' })
    expect(chatWait('c1', [top, layer])).toMatchObject({ label: 'Waiting for #605 to merge first', merges: ['m1'] })
    // The one below failed: the chain needs you, though the top itself waits.
    const failed = { ...layer, you: true as const, failed: ['Changelog'], said: 'Changelog failed.' }
    expect(chatWait('c1', [top, failed])).toMatchObject({
      label: '#605’s Changelog failed',
      detail: 'Changelog failed.',
      needsYou: true,
      merges: ['m1'],
    })
    // The one below merged: the top waits on its own checks.
    expect(chatWait('c1', [top, { ...layer, status: 'merged' }])?.label).toBe('Waiting on #606’s checks')
    // The top ended on its own (closed), leaving the one below waiting: that one's the wait now.
    expect(chatWait('c1', [{ ...top, status: 'cancelled' }, layer])).toMatchObject({
      label: 'Waiting on #605’s checks',
      merges: ['m3'],
    })
  })
})

describe('chatWaits', () => {
  it('gives each waiting chat its wait', () => {
    const waits = chatWaits([merge(), merge({ id: 'm2', chatId: 'c2', status: 'merged' })])
    expect(Object.keys(waits)).toEqual(['c1'])
  })
})

describe('chatWait with Carry on when done', () => {
  const carryOn = (change: Partial<CarryOn> = {}): CarryOn => ({
    id: 'w1',
    chatId: 'c1',
    askedAt: 2000,
    then: 'merge it.',
    on: { kind: 'checks', folder: '/repo', repo: 'me/repo', pr: 642, url: 'https://github.com/me/repo/pull/642' },
    said: 'Waiting for Tests.',
    ...change,
  })

  it('says what the model waits on, and Stop waiting stops only that', () => {
    expect(chatWait('c1', [], [carryOn()])).toEqual({
      label: 'Waiting on #642’s checks',
      detail: 'Waiting for Tests.',
      since: 2000,
      needsYou: false,
      merges: [],
      carryOn: 'w1',
    })
    expect(chatWait('c1', [merge()], [carryOn({ ready: 'x' })])).toMatchObject({
      label: 'Carries on after this reply',
      merges: [],
      carryOn: 'w1',
    })
    expect(chatWait('c1', [], [carryOn({ on: { kind: 'time', at: Date.UTC(2026, 11, 31, 14, 32) } })])?.label).toMatch(
      /^Carries on at /,
    )
  })

  it('gives way to a merge that waits on you', () => {
    const wait = chatWait('c1', [merge({ you: true, said: 'Waiting for a review.' })], [carryOn()])
    expect(wait).toMatchObject({ label: '#606 needs you', needsYou: true, merges: ['m1'] })
    expect(wait?.carryOn).toBeUndefined()
  })

  it('counts a chat that only has a carry-on in the menu bar', () => {
    expect(Object.keys(chatWaits([], [carryOn({ chatId: 'c9' })]))).toEqual(['c9'])
  })

  it('names the chats it started that it waits on, in amber when one needs you', () => {
    const on = (...chats: WaitedChat[]): Partial<CarryOn> => ({ on: { kind: 'chats', chats } })
    const review: WaitedChat = { id: 'k1', title: 'Review #512', model: 'Codex', state: 'running' }
    const docs: WaitedChat = { id: 'k2', title: 'Docs', state: 'running' }
    const tests: WaitedChat = { id: 'k3', title: 'A very long title for a chat that goes on and on', state: 'running' }
    expect(chatWait('c1', [], [carryOn(on(review))])).toMatchObject({
      label: 'Waiting on “Review #512” in Codex',
      needsYou: false,
    })
    expect(chatWait('c1', [], [carryOn(on(review, docs))])?.label).toBe('Waiting on “Review #512” and “Docs”')
    expect(chatWait('c1', [], [carryOn(on({ ...review, state: 'ended' }, docs))])?.label).toBe('Waiting on “Docs”')
    expect(chatWait('c1', [], [carryOn(on(review, docs, tests))])?.label).toBe('Waiting on 3 chats')
    expect(chatWait('c1', [], [carryOn(on(tests))])?.label).toBe('Waiting on “A very long title for a chat that goes…”')
    expect(chatWait('c1', [], [carryOn(on(review, { ...docs, state: 'needs-you' }))])).toMatchObject({
      label: 'Needs you in “Docs”',
      needsYou: true,
      carryOn: 'w1',
    })
    expect(chatsSaid([{ ...review, state: 'ended' }, { ...docs, how: 'deleted', state: 'ended' }, tests])).toBe(
      '“Review #512” has finished. “Docs” was deleted. “A very long title for a chat that goes…” is replying.',
    )
  })
})
