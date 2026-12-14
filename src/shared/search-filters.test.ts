import { describe, expect, it } from 'vitest'
import { dateRange, filterSuggestions, finishFilter, parseSearch, withFilter, withoutFilter } from './search-filters'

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
    expect(dateRange('Last  Week', now)).toEqual({ start: day(2026, 11, 11), end: day(2026, 11, 19) })
    expect(dateRange('2026-02-31', now)).toBeNull()
    expect(dateRange('2026-13', now)).toBeNull()

    expect(parseSearch('after:2026-11 before:"last week"', now).filters).toMatchObject({
      after: day(2026, 11, 1),
      before: day(2026, 11, 11),
    })
    expect(parseSearch('before:last week tax', now)).toMatchObject({
      text: 'tax',
      filters: { after: null, before: day(2026, 11, 11) },
    })
    expect(parseSearch('on:yesterday', now).filters).toMatchObject({
      after: day(2026, 11, 17),
      before: day(2026, 11, 18),
    })
  })

  it('adds and takes out a filter, as the menu and a chip’s × do', () => {
    expect(withFilter('tax', 'after:last week')).toBe('tax after:"last week" ')
    expect(withFilter('', 'has:pdf')).toBe('has:pdf ')
    const query = 'tax has:pdf #money'
    const [has] = parseSearch(query, now).words
    expect(withoutFilter(query, has!)).toBe('tax #money')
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
