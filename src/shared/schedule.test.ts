import { describe, expect, it } from 'vitest'
import { dueText, isDue, lastDue, nextDue, scheduleText, WEEKDAYS } from './schedule'

// Monday 14 December 2026, local time.
const at = (day: number, hours: number, minutes = 0) => new Date(2026, 11, day, hours, minutes)

describe('schedules (9.15)', () => {
  const weekdays9 = { kind: 'days' as const, days: WEEKDAYS, time: '09:00' }

  it('finds the last and next time a schedule is due, skipping days it doesn’t run', () => {
    expect(lastDue(weekdays9, at(14, 10))).toEqual(at(14, 9))
    expect(lastDue(weekdays9, at(14, 8))).toEqual(at(11, 9)) // Friday's, before Monday's 9:00
    expect(nextDue(weekdays9, at(18, 9, 30))).toEqual(at(21, 9)) // after Friday's, next Monday
    const everyThree = { kind: 'hours' as const, every: 3 }
    expect(lastDue(everyThree, at(14, 10, 15))).toEqual(at(14, 9))
    expect(nextDue(everyThree, at(14, 22))).toEqual(at(15, 0))
  })

  it('runs once for however many times it was missed, and not for a time before it was set', () => {
    // Set on Thursday at 10:00, after that day's 9:00: nothing due until Friday's.
    const set = at(10, 10).getTime()
    expect(isDue(weekdays9, set, at(10, 23))).toBe(false)
    expect(isDue(weekdays9, set, at(11, 9))).toBe(true)
    // Asleep over the weekend: on Monday at 11:00 it's due once (for Monday's 9:00).
    const ranFriday = at(11, 9).getTime()
    expect(isDue(weekdays9, ranFriday, at(14, 11))).toBe(true)
    expect(isDue(weekdays9, at(14, 11).getTime(), at(14, 12))).toBe(false)
  })

  it('says a schedule and a due time in words', () => {
    expect(scheduleText(weekdays9)).toBe('Weekdays at 09:00')
    expect(scheduleText({ kind: 'days', days: [3, 1], time: '18:30' })).toBe('Mon, Wed at 18:30')
    expect(scheduleText({ kind: 'days', days: [0, 1, 2, 3, 4, 5, 6], time: '07:00' })).toBe('Every day at 07:00')
    expect(scheduleText({ kind: 'hours', every: 1 })).toBe('Every hour')
    expect(dueText(at(14, 9))).toBe('Mon 14 Dec, 09:00')
  })
})
