import { describe, expect, it } from 'vitest'
import {
  dateGroup,
  formatSeconds,
  formatTokens,
  groupByDate,
  listOf,
  oneLine,
  withArticle,
  formatRunning,
  shortAgo,
} from './format'

const now = new Date(2026, 11, 1, 9, 30).getTime() // 1 Dec 2026, 9:30
const at = (month: number, day: number, year = 2026): number => new Date(year, month, day, 23, 0).getTime()

describe('dateGroup', () => {
  it('goes by calendar day, not hours ago', () => {
    expect(dateGroup(at(11, 1), now)).toBe('Today')
    expect(dateGroup(at(10, 30), now)).toBe('Yesterday') // under 11 hours ago, but yesterday
    expect(dateGroup(at(10, 25), now)).toBe('Previous 7 days')
    expect(dateGroup(at(10, 4), now)).toBe('Previous 30 days')
  })

  it('names the month, and the year when it isn’t this one', () => {
    expect(dateGroup(at(9, 10), now)).toBe(new Date(at(9, 10)).toLocaleDateString(undefined, { month: 'long' }))
    expect(dateGroup(at(9, 10, 2025), now)).toBe(
      new Date(at(9, 10, 2025)).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
    )
  })
})

describe('groupByDate', () => {
  it('keeps the order and groups neighbours with the same label', () => {
    const chats = [at(11, 1), at(11, 1), at(10, 30), at(10, 25)].map((lastActiveAt, id) => ({ id, lastActiveAt }))
    expect(groupByDate(chats, now).map((g) => [g.label, g.items.map((c) => c.id)])).toEqual([
      ['Today', [0, 1]],
      ['Yesterday', [2]],
      ['Previous 7 days', [3]],
    ])
  })
})

describe('formatTokens', () => {
  it('shortens big counts', () => {
    expect(formatTokens(950)).toBe('950')
    expect(formatTokens(272_000)).toBe('272K')
    expect(formatTokens(1_050_000)).toBe('1.05M')
  })
})

describe('oneLine', () => {
  it('joins lines and squeezes spaces', () => {
    expect(oneLine('  Review\n\n this   code ')).toBe('Review this code')
  })
})

describe('withArticle', () => {
  it('picks a or an by the first letter', () => {
    expect(withArticle('OpenAI')).toBe('an OpenAI')
    expect(withArticle('Anthropic')).toBe('an Anthropic')
    expect(withArticle('Gemini')).toBe('a Gemini')
    expect(withArticle('xAI')).toBe('an xAI')
    expect(withArticle('SpaceXSI')).toBe('a SpaceXSI')
    expect(withArticle('xylophone')).toBe('a xylophone')
  })
})

describe('listOf', () => {
  it('lists names with commas and a last “and”', () => {
    expect(listOf(['Anthropic', 'OpenAI', 'Gemini'])).toBe('Anthropic, OpenAI and Gemini')
    expect(listOf(['Anthropic'])).toBe('Anthropic')
  })
})

describe('formatSeconds', () => {
  it('says seconds, then minutes and seconds, and never 0s', () => {
    expect(formatSeconds(12_400)).toBe('12s')
    expect(formatSeconds(65_000)).toBe('1m 5s')
    expect(formatSeconds(120_000)).toBe('2m')
    expect(formatSeconds(200)).toBe('1s')
  })
})

describe('formatRunning (12.19)', () => {
  it('counts seconds for a minute, then minutes, then hours', () => {
    expect(formatRunning(1_000)).toBe('1s')
    expect(formatRunning(59_999)).toBe('59s')
    expect(formatRunning(60_000)).toBe('1m')
    expect(formatRunning(72_000)).toBe('1m')
    expect(formatRunning(3_599_000)).toBe('59m')
    expect(formatRunning(3_725_000)).toBe('1h')
  })
})

describe("shortAgo (Liam's list)", () => {
  const ago = (ms: number): string => shortAgo(now - ms, now)
  const minute = 60_000
  const day = 24 * 60 * minute

  it('says how long ago in a few letters', () => {
    expect(ago(20_000)).toBe('now')
    expect(ago(5 * minute)).toBe('5m')
    expect(ago(3 * 60 * minute)).toBe('3h')
    expect(ago(2 * day)).toBe('2d')
    expect(ago(6 * day)).toBe('6d')
    expect(ago(7 * day)).toBe('1w')
    expect(ago(29 * day)).toBe('4w')
    expect(ago(30 * day)).toBe('1mo')
    expect(ago(200 * day)).toBe('6mo')
    expect(ago(800 * day)).toBe('2y')
  })
})
