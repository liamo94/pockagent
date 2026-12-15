import { describe, expect, it } from 'vitest'
import {
  dateRange,
  filterSuggestions,
  finishFilter,
  parseSearch,
  searchIn,
  withFilter,
  withoutFilter,
} from './search-filters'

// Wednesday 18 November 2026, 15:00 on this Mac's clock.
const now = new Date(2026, 10, 18, 15).getTime()
const day = (y: number, m: number, d: number): number => new Date(y, m - 1, d).getTime()

describe('search filters (11.3)', () => {
  it('splits filters from the text to search for', () => {
    const parsed = parseSearch('trip model:Opus has:images #Travel budget', now)
    expect(parsed.text).toBe('trip budget')
    expect(parsed.filters).toEqual({ models: ['opus'], has: ['image'], after: null, before: null, tags: ['Travel'] })
    expect(parsed.words.map((w) => w.label)).toEqual(['Model: Opus', 'Has: image', '#Travel'])
  })

  it('leaves what isn’t a filter to be searched for', () => {
    expect(parseSearch('has:nothing after:soon http://x.com #', now)).toMatchObject({
      text: 'has:nothing after:soon http://x.com #',
      words: [],
    })
  })

  it('reads dates, days, months and words, from the chat’s last message', () => {
    expect(dateRange('2026-11-03', now)).toEqual({ start: day(2026, 11, 3), end: day(2026, 11, 4) })
    expect(dateRange('2026-11', now)).toEqual({ start: day(2026, 11, 1), end: day(2026, 12, 1) })
    expect(dateRange('2025', now)).toEqual({ start: day(2025, 1, 1), end: day(2026, 1, 1) })
    expect(dateRange('yesterday', now)).toEqual({ start: day(2026, 11, 17), end: day(2026, 11, 18) })
    // The 7 days up to and including today, as the menu's "Last 7 days".
    expect(dateRange('Last  Week', now)).toEqual({ start: day(2026, 11, 12), end: day(2026, 11, 19) })
    expect(dateRange('last month', now)).toEqual({ start: day(2026, 10, 20), end: day(2026, 11, 19) })
    expect(dateRange('2026-02-31', now)).toBeNull()
    expect(dateRange('2026-13', now)).toBeNull()

    expect(parseSearch('after:2026-11 before:"last week"', now).filters).toMatchObject({
      after: day(2026, 11, 1),
      before: day(2026, 11, 12),
    })
    expect(parseSearch('before:last week tax', now)).toMatchObject({
      text: 'tax',
      filters: { after: null, before: day(2026, 11, 12) },
    })
    expect(parseSearch('on:yesterday', now).filters).toMatchObject({
      after: day(2026, 11, 17),
      before: day(2026, 11, 18),
    })
  })

  it('reads a tag of two words in quotes, and types one that way', () => {
    const parsed = parseSearch('budget #"travel plans"', now)
    expect(parsed).toMatchObject({ text: 'budget', filters: { tags: ['travel plans'] } })
    expect(parsed.words.map((w) => w.label)).toEqual(['#travel plans'])
    expect(withFilter('budget', '#travel plans')).toBe('budget #"travel plans" ')
    expect(withoutFilter('budget #"travel plans" ', parsed.words[0]!)).toBe('budget')
    expect(filterSuggestions('#"tr', [], ['travel plans'])).toEqual(['#travel plans'])
    expect(finishFilter('#tr', '#travel plans')).toBe('#"travel plans" ')
  })

  it('adds and takes out a filter, as the menu and a chip’s × do', () => {
    expect(withFilter('tax', 'after:last week')).toBe('tax after:"last week" ')
    expect(withFilter('', 'has:pdf')).toBe('has:pdf ')
    const query = 'tax has:pdf #money'
    const [has] = parseSearch(query, now).words
    expect(withoutFilter(query, has!)).toBe('tax #money')
  })

  it('searches a list filtered to a tag with the tag as a filter, so the limits count only its chats', () => {
    expect(searchIn('budget', { kind: 'tag', name: 'travel plans' })).toBe('budget #"travel plans" ')
    expect(searchIn('', { kind: 'tag', name: 'tax' })).toBe('')
    expect(searchIn('budget', { kind: 'folder', path: '/x' })).toBe('budget')
  })

  it('suggests how to finish the filter you’re typing', () => {
    expect(filterSuggestions('tax has:p', [], [])).toEqual(['has:pdf'])
    expect(filterSuggestions('on:y', [], [])).toEqual(['on:yesterday'])
    expect(filterSuggestions('model:', ['opus', 'gpt-5'], [])).toEqual(['model:opus', 'model:gpt-5'])
    expect(filterSuggestions('#tr', [], ['travel', 'tax'])).toEqual(['#travel'])
    expect(filterSuggestions('tax', [], [])).toEqual([])
    expect(finishFilter('tax has:p', 'has:pdf')).toBe('tax has:pdf ')
    expect(finishFilter('after:la', 'after:last week')).toBe('after:"last week" ')
  })
})

describe('has:changes (12.19)', () => {
  it('filters to chats that changed files, with a chip that says so', () => {
    const parsed = parseSearch('fix has:changes', Date.now())
    expect(parsed.filters.has).toEqual(['change'])
    expect(parsed.words.map((w) => w.label)).toEqual(['Changed files'])
    expect(parsed.text).toBe('fix')
  })
})
