import { describe, expect, it } from 'vitest'
import { DEFAULT_SNOOZE_TIMES, snoozeAt, snoozeChoices, snoozeLabel, snoozeShort, snoozeable } from './snooze'

// Friday 1 January 2027, 10:00 where the tests run: every date here is local, so the time zone
// doesn't matter.
const now = new Date(2027, 0, 1, 10, 0).getTime()
const local = (month: number, day: number, hours: number, minutes = 0, year = 2027): number =>
  new Date(year, month, day, hours, minutes).getTime()

describe('snoozeAt', () => {
  it('reads a while from now', () => {
    expect(snoozeAt('in 3 hours', now)).toBe(now + 3 * 3_600_000)
    expect(snoozeAt('in 20 min', now)).toBe(now + 20 * 60_000)
    expect(snoozeAt('2h', now)).toBe(now + 2 * 3_600_000)
    expect(snoozeAt('in an hour', now)).toBe(now + 3_600_000)
    expect(snoozeAt('in a day', now)).toBe(now + 86_400_000)
    expect(snoozeAt('in 1.5 hours', now)).toBe(now + 5_400_000)
    expect(snoozeAt('in 2 weeks', now)).toBe(now + 14 * 86_400_000)
  })

  it('reads a time alone as today’s, or tomorrow’s once it’s gone', () => {
    expect(snoozeAt('18:00', now)).toBe(local(0, 1, 18))
    expect(snoozeAt('6pm', now)).toBe(local(0, 1, 18))
    expect(snoozeAt('at 6.30 pm', now)).toBe(local(0, 1, 18, 30))
    expect(snoozeAt('9am', now)).toBe(local(0, 2, 9))
    expect(snoozeAt('noon', now)).toBe(local(0, 1, 12))
    expect(snoozeAt('tonight', now)).toBe(local(0, 1, 20))
  })

  it('reads a day, at 9:00 unless it says a time', () => {
    expect(snoozeAt('tomorrow', now)).toBe(local(0, 2, 9))
    expect(snoozeAt('tomorrow 14:30', now)).toBe(local(0, 2, 14, 30))
    expect(snoozeAt('Tomorrow at 3pm', now)).toBe(local(0, 2, 15))
    expect(snoozeAt('tomorrow evening', now)).toBe(local(0, 2, 18))
    expect(snoozeAt('today 18:00', now)).toBe(local(0, 1, 18))
    // Weekdays are the next one after today: it's Friday, so "friday" is a week away.
    expect(snoozeAt('monday', now)).toBe(local(0, 4, 9))
    expect(snoozeAt('next mon 8am', now)).toBe(local(0, 4, 8))
    expect(snoozeAt('saturday 9:00', now)).toBe(local(0, 2, 9))
    expect(snoozeAt('fri', now)).toBe(local(0, 8, 9))
    expect(snoozeAt('thurs 17:00', now)).toBe(local(0, 7, 17))
  })

  it('reads dates, day first, with next year’s for one already gone', () => {
    expect(snoozeAt('12 jan', now)).toBe(local(0, 12, 9))
    expect(snoozeAt('jan 12 4pm', now)).toBe(local(0, 12, 16))
    expect(snoozeAt('3rd March', now)).toBe(local(2, 3, 9))
    expect(snoozeAt('12/2', now)).toBe(local(1, 12, 9))
    expect(snoozeAt('2027-06-30 10:15', now)).toBe(local(5, 30, 10, 15))
    expect(snoozeAt('2 jan 2028', now)).toBe(local(0, 2, 9, 0, 2028))
    // A date with no year that's gone this year: 31 December was yesterday.
    expect(snoozeAt('31 dec', now)).toBe(local(11, 31, 9))
  })

  it('reads the usual phrases', () => {
    expect(snoozeAt('later today', now)).toBe(now + 3 * 3_600_000)
    expect(snoozeAt('this evening', now)).toBe(local(0, 1, 18))
    expect(snoozeAt('this weekend', now)).toBe(local(0, 2, 9))
    expect(snoozeAt('next week', now)).toBe(local(0, 4, 9))
    expect(snoozeAt('until tomorrow morning', now)).toBe(local(0, 2, 9))
  })

  it('reads this weekend as this one, never next weekend', () => {
    // Saturday 2 January: today at 9:00 until it's gone, then Sunday's.
    expect(snoozeAt('this weekend', local(0, 2, 8))).toBe(local(0, 2, 9))
    expect(snoozeAt('this weekend', local(0, 2, 10))).toBe(local(0, 3, 9))
    // Sunday 3 January: today's, or nothing once it's gone.
    expect(snoozeAt('weekend', local(0, 3, 8))).toBe(local(0, 3, 9))
    expect(snoozeAt('this weekend', local(0, 3, 10))).toBeNull()
  })

  it('reads today’s date, once its time has gone, as next year’s', () => {
    expect(snoozeAt('1 jan', now)).toBe(local(0, 1, 9, 0, 2028))
    expect(snoozeAt('1 jan 18:00', now)).toBe(local(0, 1, 18))
    expect(snoozeAt('1/1', now)).toBe(local(0, 1, 9, 0, 2028))
  })

  it('reads tonight as today’s, never tomorrow night', () => {
    expect(snoozeAt('tonight', local(0, 1, 21))).toBeNull()
  })

  it('reads a time alone under a minute away as tomorrow’s', () => {
    expect(snoozeAt('10:01', now + 30_000)).toBe(local(0, 2, 10, 1))
  })

  it('doesn’t take words that are only an object’s own names', () => {
    for (const words of ['constructor', '__proto__', 'toString', 'tomorrow constructor', 'in 3 constructor'])
      expect(snoozeAt(words, now)).toBeNull()
  })

  it('gives null for what it can’t read, or what’s gone', () => {
    for (const words of ['', 'whenever', 'in 3 bananas', '25:00', '13pm', '31 feb', 'tomorrow at lunchtime', 'jan'])
      expect(snoozeAt(words, now)).toBeNull()
    expect(snoozeAt('today 9:00', now)).toBeNull()
    // Gone before you could pick it, or past what a date can hold.
    expect(snoozeAt('in 0.0001 minutes', now)).toBeNull()
    expect(snoozeAt('in 999999999 days', now)).toBeNull()
    expect(snoozeAt('2026-06-01', now)).toBeNull()
  })
})

describe('snoozeable', () => {
  it('takes a real time ahead, within ten years', () => {
    expect(snoozeable(now + 60_000, now)).toBe(true)
    expect(snoozeable(now + 30_000, now)).toBe(false)
    // Main's check: any time still ahead, not a minute.
    expect(snoozeable(now + 1, now, 0)).toBe(true)
    expect(snoozeable(now - 1, now, 0)).toBe(false)
    for (const time of [Number.NaN, Number.POSITIVE_INFINITY, 1e20, now + 11 * 365 * 86_400_000])
      expect(snoozeable(time, now, 0)).toBe(false)
  })
})

describe('snoozeChoices', () => {
  it('offers each time that hasn’t gone, and not two at the same moment', () => {
    // Friday 10:00: tomorrow morning and this weekend are both Saturday 9:00.
    expect(snoozeChoices(DEFAULT_SNOOZE_TIMES, now).map((c) => c.name)).toEqual([
      'Later today',
      'This evening',
      'Tomorrow morning',
      'Next week',
    ])
    // After six there's no evening left today.
    const late = local(0, 4, 19)
    expect(snoozeChoices(DEFAULT_SNOOZE_TIMES, late).map((c) => c.name)).not.toContain('This evening')
    expect(snoozeChoices([{ name: 'Nonsense', when: 'whenever' }], now)).toEqual([])
  })
})

describe('snoozeLabel', () => {
  it('says the day as near as it can, then the time', () => {
    expect(snoozeLabel(local(0, 1, 18), now)).toMatch(/^Today, /)
    expect(snoozeLabel(local(0, 2, 9), now)).toMatch(/^Tomorrow, /)
    expect(snoozeLabel(local(0, 4, 9), now)).toMatch(/^Mon, /)
    expect(snoozeLabel(local(0, 12, 9), now)).toMatch(/12/)
    expect(snoozeLabel(local(0, 12, 9, 0, 2028), now)).toMatch(/2028/)
    expect(snoozeShort(local(0, 4, 9), now)).toBe('Mon')
  })
})
