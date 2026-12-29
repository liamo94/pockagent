import { describe, expect, it } from 'vitest'
import { mergeHeadline, placeText, type MergeRequest } from './merges'

const request = (change: Partial<MergeRequest> = {}): MergeRequest => ({
  id: 'r1',
  chatId: 'c1',
  folder: '/repo',
  repo: 'me/app',
  pr: 4,
  title: 'Top',
  url: 'https://github.com/me/app/pull/4',
  base: 'main',
  head: 'aaa',
  askedAt: 0,
  status: 'waiting',
  said: '',
  checks: ['Check'],
  ...change,
})

describe('merge words', () => {
  it('names every pull request a stack merges', () => {
    expect(mergeHeadline(request())).toBe('Merges #4 when Check passes')
    const stack = { number: 9, below: [{ pr: 3, head: 'h', title: 'Bottom' }] }
    expect(mergeHeadline(request({ stack }))).toBe('Merges #3 and #4 when Check passes')
    expect(mergeHeadline(request({ stack, status: 'merged' }))).toBe('Merged #3 and #4 into main')
  })

  it('says where it is in the line', () => {
    expect(placeText(request())).toBeNull()
    expect(placeText(request({ place: { position: 2, after: 571 } }))).toBe('2nd to merge, after #571')
    expect(placeText(request({ place: { position: 5, after: 9 } }))).toBe('5th to merge, after #9')
  })
})
