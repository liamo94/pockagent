import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import {
  dateFormat,
  dateGroup,
  formatSeconds,
  formatTokens,
  groupByDate,
  listOf,
  oneLine,
  withArticle,
  formatRunning,
  shortAgo,
  timeAgo,
} from './format'
import { setLocale } from './locale'

// shared/ is type-checked for the window too, which has no Node types; the tests run in Node.
declare const process: { env: Record<string, string | undefined> }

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

describe('dates from kept formatters', () => {
  // What dateGroup and timeAgo said when each call made its own formatter (toLocaleDateString).
  const startOfDay = (time: number): number => new Date(time).setHours(0, 0, 0, 0)
  const oldDateGroup = (time: number, now: number, locale: string | undefined): string => {
    const days = Math.round((startOfDay(now) - startOfDay(time)) / 86_400_000)
    if (days <= 0) return 'Today'
    if (days === 1) return 'Yesterday'
    if (days < 7) return 'Previous 7 days'
    if (days < 30) return 'Previous 30 days'
    const date = new Date(time)
    const thisYear = date.getFullYear() === new Date(now).getFullYear()
    return date.toLocaleDateString(locale, thisYear ? { month: 'long' } : { month: 'long', year: 'numeric' })
  }
  const oldTimeAgo = (time: number, now: number, locale: string | undefined): string => {
    const minutes = Math.floor((now - time) / 60_000)
    if (minutes < 1) return 'Just now'
    if (minutes < 60) return `${minutes}m ago`
    const hours = Math.floor(minutes / 60)
    if (hours < 24) return `${hours}h ago`
    const days = Math.floor(hours / 24)
    if (days < 7) return `${days}d ago`
    return new Date(time).toLocaleDateString(locale, { month: 'short', day: 'numeric' })
  }
  const zone = process.env.TZ
  let clock = Date.now()
  afterEach(() => {
    setLocale(undefined)
    vi.useRealTimers()
  })
  afterAll(() => {
    if (zone === undefined) delete process.env.TZ
    else process.env.TZ = zone
  })

  /** Moments around each boundary: midnights, 7 and 30 days, months and years, clock changes. */
  function moments(now: number): number[] {
    const day = new Date(now)
    const out: number[] = []
    const around = (midnight: number): void => void out.push(midnight, midnight - 1, midnight + 12 * 3_600_000)
    for (let back = 0; back <= 35; back++)
      around(new Date(day.getFullYear(), day.getMonth(), day.getDate() - back).getTime())
    for (let back = 0; back <= 14; back++) around(new Date(day.getFullYear(), day.getMonth() - back, 1).getTime())
    for (const ms of [0, 30_000, 59_999, 60_000, 3_599_999, 3_600_000, 86_399_999, 86_400_000, 7 * 86_400_000 - 1])
      out.push(now - ms)
    return out
  }
  const nows = [
    new Date(2026, 11, 25, 9, 30).getTime(), // Christmas morning
    new Date(2027, 0, 1, 0, 0, 30).getTime(), // just past New Year's midnight
    new Date(2026, 2, 29, 12, 0).getTime(), // Europe's clocks went forward that night
    new Date(2026, 10, 1, 23, 59).getTime(), // the US's go back
  ]

  for (const tz of ['UTC', 'Europe/London', 'America/Los_Angeles', 'Pacific/Auckland', 'Asia/Kolkata']) {
    it(`says the same as toLocaleDateString in ${tz}, in any locale`, () => {
      process.env.TZ = tz
      // Two minutes on, so the formatters see the new zone.
      clock += 120_000
      vi.useFakeTimers({ now: clock })
      for (const locale of [undefined, 'en-GB', 'en-US', 'fr-FR', 'de-DE', 'ja-JP', 'ar-EG', 'he-IL']) {
        setLocale(locale)
        for (const now of nows) {
          for (const time of moments(now)) {
            expect(dateGroup(time, now)).toBe(oldDateGroup(time, now, locale))
            expect(timeAgo(time, now)).toBe(oldTimeAgo(time, now, locale))
          }
        }
      }
    })
  }

  it('says a date out of range is invalid, as toLocaleDateString did', () => {
    expect(timeAgo(Number.NaN, now)).toBe(oldTimeAgo(Number.NaN, now, undefined))
    expect(dateGroup(Number.NaN, now)).toBe(oldDateGroup(Number.NaN, now, undefined))
    expect(timeAgo(-9e15, now)).toBe('Invalid Date')
  })

  it('makes one formatter per locale and options', () => {
    expect(dateFormat('fr-FR', { month: 'long' })).toBe(dateFormat('fr-FR', { month: 'long' }))
    expect(dateFormat('fr-FR', { month: 'long' })).not.toBe(dateFormat('de-DE', { month: 'long' }))
    expect(dateFormat('fr-FR', { month: 'long' })).not.toBe(dateFormat('fr-FR', { month: 'short' }))
  })

  it('starts again when the time zone changes', () => {
    clock += 120_000
    vi.useFakeTimers({ now: clock })
    process.env.TZ = 'UTC'
    vi.advanceTimersByTime(61_000)
    const newYear = new Date('2026-12-31T23:45:00Z').getTime()
    expect(dateFormat('en-GB', { month: 'long' }).format(newYear)).toBe('December')
    process.env.TZ = 'Pacific/Auckland'
    vi.advanceTimersByTime(61_000)
    expect(dateFormat('en-GB', { month: 'long' }).format(newYear)).toBe('January')
  })
})
